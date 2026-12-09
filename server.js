// Vitalis · servidor da plataforma VitaFlow 90D
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { Pool, types } = require('pg');
const { alertsFor, latestValues, isRedDay } = require('./alerts');

types.setTypeParser(1082, v => v); // colunas date chegam como 'AAAA-MM-DD'

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const CONSENT_VERSION = '2026-12-v1';
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined, max: 10 });
const q = (t, p) => pool.query(t, p);
pool.on('error', e => console.error('Conexão com o banco caiu (o pool reconecta sozinho):', e.code || e.message));
process.on('unhandledRejection', e => console.error('Erro não tratado:', e));

// Estado da inicialização: o servidor sobe na hora e conecta ao banco em segundo plano.
const STATE = { ready: false, step: 'iniciando', error: null, attempts: 0, since: new Date().toISOString() };
function dbInfo() {
  const raw = process.env.DATABASE_URL || '';
  try { const u = new URL(raw); return { configured: true, host: u.hostname, port: u.port || '5432', database: u.pathname.slice(1) }; }
  catch { return { configured: !!raw.trim(), host: null, valid: false }; }
}

const STAFF = ['admin', 'medico', 'nutri', 'personal'];
const ROLE_LABEL = { admin: 'Gestão', medico: 'Médico', nutri: 'Nutricionista', personal: 'Personal', paciente: 'Paciente' };

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], frameAncestors: ["'none'"],
    upgradeInsecureRequests: PROD ? [] : null
  } }
}));
app.use(express.json({ limit: '200kb' }));
app.get('/healthz', (req, res) => res.json({
  ok: STATE.ready, step: STATE.step, error: STATE.error, attempts: STATE.attempts, since: STATE.since,
  db: dbInfo(), admin: { email: !!process.env.ADMIN_EMAIL, password: !!process.env.ADMIN_PASSWORD },
  env: { NODE_ENV: process.env.NODE_ENV || null, PORT: process.env.PORT || null, node: process.version, commit: (process.env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 7) || null }
}));
app.use('/api', (req, res, next) => STATE.ready ? next() : bad(res, 'Sistema iniciando, tente de novo em instantes.', 503));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: PROD ? '1h' : 0, index: 'index.html' }));

// ---------- utilidades ----------
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const today = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // horário de Brasília
// O aparelho do paciente pode estar em outro fuso: aceita até o dia seguinte ao de Brasília.
const maxDay = () => new Date(Date.now() + 14 * 3600e3).toISOString().slice(0, 10);
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s));
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const IDENT = /(\d{3}\.?\d{3}\.?\d{3}-?\d{2})|(\(?\d{2}\)?\s?9?\d{4}-?\d{4})|([\w.+-]+@[\w-]+\.[\w.]+)/;
const cookie = (req, name) => { const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)')); return m ? decodeURIComponent(m[1]) : null; };
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const audit = (req, action, patientId, meta) => q('insert into audit(user_id,action,patient_id,meta,ip) values($1,$2,$3,$4,$5)', [req.user ? req.user.id : null, action, patientId || null, meta ? JSON.stringify(meta) : null, req.ip]).catch(e => console.error('audit', e.message));
const inviteCode = () => crypto.randomBytes(5).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 8);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Escritas exigem JSON: bloqueia formulários de outros sites (CSRF) junto com SameSite=Lax.
app.use('/api', (req, res, next) => { if (req.method !== 'GET' && !req.is('application/json')) return bad(res, 'Envie JSON', 415); next(); });
// IDs inválidos na URL viram 404 em vez de erro do banco.
app.param('id', (req, res, next, id) => (UUID.test(id) ? next() : bad(res, 'Não encontrado', 404)));

async function startSession(res, req, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await q("insert into sessions(token_hash,user_id,expires_at,ip,ua) values($1,$2,now()+interval '14 days',$3,$4)", [sha(token), userId, req.ip, str(req.headers['user-agent'], 200)]);
  res.cookie('vs', token, { httpOnly: true, secure: PROD, sameSite: 'lax', maxAge: 14 * 864e5, path: '/' });
}

const auth = wrap(async (req, res, next) => {
  const t = cookie(req, 'vs');
  if (!t) return bad(res, 'Faça login', 401);
  const r = await q('select u.* from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now() and u.active', [sha(t)]);
  if (!r.rows[0]) return bad(res, 'Sessão expirada', 401);
  req.user = r.rows[0];
  next();
});
const staff = (req, res, next) => (STAFF.includes(req.user.role) ? next() : bad(res, 'Acesso restrito à equipe', 403));
const admin = (req, res, next) => (req.user.role === 'admin' ? next() : bad(res, 'Acesso restrito à gestão', 403));
const patientOnly = wrap(async (req, res, next) => {
  if (req.user.role !== 'paciente') return bad(res, 'Área do paciente', 403);
  const r = await q('select * from patients where user_id=$1', [req.user.id]);
  if (!r.rows[0]) return bad(res, 'Conta sem ficha vinculada', 404);
  req.patient = r.rows[0];
  next();
});

const loginLimit = rateLimit({ windowMs: 15 * 60e3, limit: 30, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: 'Muitas tentativas. Espere 15 minutos.' } });

// ---------- autenticação ----------
app.post('/api/login', loginLimit, wrap(async (req, res) => {
  const email = str(req.body.email, 200).toLowerCase(), pw = String(req.body.password || '');
  const r = await q('select * from users where email=$1', [email]);
  const u = r.rows[0];
  if (!u || !u.active || !(await bcrypt.compare(pw, u.pass_hash))) return bad(res, 'E-mail ou senha incorretos', 401);
  await startSession(res, req, u.id);
  req.user = u; audit(req, 'login');
  res.json({ ok: true });
}));

app.post('/api/logout', wrap(async (req, res) => {
  const t = cookie(req, 'vs'); if (t) await q('delete from sessions where token_hash=$1', [sha(t)]);
  res.clearCookie('vs', { path: '/' }); res.json({ ok: true });
}));

app.get('/api/invite/:code', loginLimit, wrap(async (req, res) => {
  const r = await q('select code from patients where invite_code=$1 and user_id is null', [str(req.params.code, 20).toUpperCase()]);
  if (!r.rows[0]) return bad(res, 'Convite inválido ou já usado', 404);
  res.json({ code: r.rows[0].code });
}));

app.post('/api/signup', loginLimit, wrap(async (req, res) => {
  const code = str(req.body.invite, 20).toUpperCase(), email = str(req.body.email, 200).toLowerCase(), name = str(req.body.name, 80), pw = String(req.body.password || '');
  if (!req.body.consent) return bad(res, 'É preciso aceitar o termo de consentimento');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad(res, 'E-mail inválido');
  if (pw.length < 8) return bad(res, 'A senha precisa ter pelo menos 8 caracteres');
  if (!name) return bad(res, 'Informe como quer ser chamado');
  const client = await pool.connect();
  try {
    await client.query('begin');
    const p = (await client.query('select id from patients where invite_code=$1 and user_id is null for update', [code])).rows[0];
    if (!p) { await client.query('rollback'); return bad(res, 'Convite inválido ou já usado', 404); }
    if ((await client.query('select 1 from users where email=$1', [email])).rows[0]) { await client.query('rollback'); return bad(res, 'Este e-mail já tem conta. Faça login.'); }
    const u = (await client.query("insert into users(email,pass_hash,name,role,consent_at,consent_version) values($1,$2,$3,'paciente',now(),$4) returning id", [email, await bcrypt.hash(pw, 11), name, CONSENT_VERSION])).rows[0];
    await client.query('update patients set user_id=$1, invite_code=null where id=$2', [u.id, p.id]);
    await client.query('commit');
    await startSession(res, req, u.id);
    req.user = { id: u.id }; audit(req, 'signup', p.id, { consent: CONSENT_VERSION });
    res.json({ ok: true });
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
}));

app.get('/api/me', auth, wrap(async (req, res) => {
  const u = req.user;
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: ROLE_LABEL[u.role], mustChange: u.must_change });
}));

app.post('/api/password', auth, wrap(async (req, res) => {
  const cur = String(req.body.current || ''), next = String(req.body.next || '');
  if (next.length < 8) return bad(res, 'A nova senha precisa ter pelo menos 8 caracteres');
  if (!(await bcrypt.compare(cur, req.user.pass_hash))) return bad(res, 'Senha atual incorreta');
  await q('update users set pass_hash=$1, must_change=false where id=$2', [await bcrypt.hash(next, 11), req.user.id]);
  await q('delete from sessions where user_id=$1 and token_hash<>$2', [req.user.id, sha(cookie(req, 'vs'))]);
  audit(req, 'password_change'); res.json({ ok: true });
}));

// ---------- carregamento de dados do paciente ----------
async function loadPatient(pid, { dayLimit = 120 } = {}) {
  const p = (await q('select * from patients where id=$1', [pid])).rows[0];
  if (!p) return null;
  const [entries, days, messages, workouts] = await Promise.all([
    q('select e.*, u.name author from entries e left join users u on u.id=e.author_id where patient_id=$1 order by date desc, created_at desc limit 400', [pid]),
    q('select date,data,red,updated_at from days where patient_id=$1 order by date desc limit $2', [pid, dayLimit]),
    q('select m.*, u.name author from messages m left join users u on u.id=m.author_id where patient_id=$1 order by created_at desc limit 100', [pid]),
    q('select * from workouts where patient_id=$1 order by position, name', [pid])
  ]);
  const alerts = alertsFor(p, entries.rows, days.rows, today());
  const lv = latestValues(entries.rows, days.rows);
  return { patient: p, entries: entries.rows, days: days.rows, messages: messages.rows, workouts: workouts.rows, alerts, latest: lv.latest, latestAt: lv.at, hist: lv.hist };
}

// ---------- equipe ----------
app.get('/api/patients', auth, staff, wrap(async (req, res) => {
  const ps = (await q('select * from patients order by status, code')).rows;
  const ids = ps.map(p => p.id);
  const [en, dy, fl, tk, um] = await Promise.all([
    q("select patient_id,type,date,vals from entries where patient_id = any($1) and type<>'note'", [ids]),
    q('select patient_id,date,data,red from days where patient_id = any($1) and date > current_date - 45', [ids]),
    q('select patient_id, count(*)::int n from flags where not resolved group by patient_id'),
    q('select patient_id, count(*)::int n from tasks where not done group by patient_id'),
    q('select patient_id, count(*)::int n from messages where from_patient and read_at is null group by patient_id')
  ]);
  const by = (rows, id) => rows.filter(r => r.patient_id === id);
  const cnt = (rows, id) => (rows.find(r => r.patient_id === id) || {}).n || 0;
  const t = today();
  res.json(ps.map(p => {
    const e = by(en.rows, p.id), d = by(dy.rows, p.id);
    const alerts = alertsFor(p, e, d, t);
    const lv = latestValues(e, d);
    const lastDay = d.map(x => x.date).sort().pop() || null;
    return { id: p.id, code: p.code, initials: p.initials, goal: p.goal, status: p.status, startDate: p.start_date, linked: !!p.user_id, invite: p.invite_code,
      alerts, flags: cnt(fl.rows, p.id), tasks: cnt(tk.rows, p.id), unread: cnt(um.rows, p.id), lastDay, peso: lv.latest.peso ?? null };
  }));
}));

function patientBody(b) {
  const code = str(b.code, 20).toUpperCase(), initials = str(b.initials, 6).toUpperCase(), restrictions = str(b.restrictions, 300);
  if (!/^[A-Z0-9-]{3,20}$/.test(code)) return { err: 'Código: use letras, números e hífen (ex.: VF-001)' };
  if (!/^[A-ZÀ-Ú. ]{1,6}$/.test(initials)) return { err: 'Use só as iniciais (até 6 letras)' };
  if (IDENT.test(restrictions)) return { err: 'Remova CPF, telefone ou e-mail das observações' };
  const status = ['ativo', 'pausado', 'concluido'].includes(b.status) ? b.status : 'ativo';
  return { code, initials, restrictions, status, sex: ['F', 'M'].includes(b.sex) ? b.sex : null, age: num(b.age), goal: str(b.goal, 40) || null, start: isDate(b.startDate) ? b.startDate : today() };
}

app.post('/api/patients', auth, staff, wrap(async (req, res) => {
  const v = patientBody(req.body); if (v.err) return bad(res, v.err);
  if ((await q('select 1 from patients where code=$1', [v.code])).rows[0]) return bad(res, 'Já existe um paciente com este código');
  const r = await q('insert into patients(code,initials,sex,age,goal,start_date,restrictions,status,invite_code,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id, invite_code',
    [v.code, v.initials, v.sex, v.age, v.goal, v.start, v.restrictions, v.status, inviteCode(), req.user.id]);
  audit(req, 'patient_create', r.rows[0].id); res.json(r.rows[0]);
}));

app.get('/api/patients/:id', auth, staff, wrap(async (req, res) => {
  const d = await loadPatient(req.params.id);
  if (!d) return bad(res, 'Paciente não encontrado', 404);
  const [tasks, flags] = await Promise.all([
    q('select t.*, a.name author, b.name done_name from tasks t left join users a on a.id=t.author_id left join users b on b.id=t.done_by where patient_id=$1 order by done, due nulls last, created_at desc', [req.params.id]),
    q('select f.*, u.name author from flags f left join users u on u.id=f.author_id where patient_id=$1 order by resolved, created_at desc', [req.params.id])
  ]);
  audit(req, 'patient_view', req.params.id);
  res.json({ ...d, tasks: tasks.rows, flags: flags.rows });
}));

app.patch('/api/patients/:id', auth, staff, wrap(async (req, res) => {
  const cur = (await q('select * from patients where id=$1', [req.params.id])).rows[0]; if (!cur) return bad(res, 'Não encontrado', 404);
  const v = patientBody({ ...cur, startDate: cur.start_date, ...req.body, code: cur.code }); if (v.err) return bad(res, v.err);
  await q('update patients set initials=$1,sex=$2,age=$3,goal=$4,start_date=$5,restrictions=$6,status=$7 where id=$8', [v.initials, v.sex, v.age, v.goal, v.start, v.restrictions, v.status, req.params.id]);
  audit(req, 'patient_update', req.params.id); res.json({ ok: true });
}));

app.post('/api/patients/:id/invite', auth, staff, wrap(async (req, res) => {
  const r = await q('update patients set invite_code=$1 where id=$2 and user_id is null returning invite_code', [inviteCode(), req.params.id]);
  if (!r.rows[0]) return bad(res, 'Paciente já tem conta vinculada');
  audit(req, 'invite_new', req.params.id); res.json(r.rows[0]);
}));

const VAL_KEYS = ['peso','gordura','massaMagra','cintura','pas','pad','glicemia','hba1c','tg','ldl','hdl','tfge','vitd'];
app.post('/api/patients/:id/entries', auth, staff, wrap(async (req, res) => {
  const type = req.body.type, text = str(req.body.text, 4000), date = req.body.date;
  if (!['note', 'measure', 'exam'].includes(type)) return bad(res, 'Tipo inválido');
  if (!isDate(date)) return bad(res, 'Data inválida');
  const vals = {}; for (const k of VAL_KEYS) { const n = num((req.body.vals || {})[k]); if (n != null) vals[k] = n; }
  if (type === 'note' && !text) return bad(res, 'Escreva a evolução');
  if (type !== 'note' && !Object.keys(vals).length) return bad(res, 'Preencha pelo menos um valor');
  if (IDENT.test(text)) return bad(res, 'Remova CPF, telefone ou e-mail do texto');
  await q('insert into entries(patient_id,type,date,role,author_id,text,vals) values($1,$2,$3,$4,$5,$6,$7)', [req.params.id, type, date, req.user.role, req.user.id, text || null, vals]);
  audit(req, 'entry_create', req.params.id, { type }); res.json({ ok: true });
}));

app.delete('/api/entries/:id', auth, staff, wrap(async (req, res) => {
  const r = await q('delete from entries where id=$1 and (author_id=$2 or $3) returning patient_id', [req.params.id, req.user.id, req.user.role === 'admin']);
  if (!r.rows[0]) return bad(res, 'Só quem registrou (ou a gestão) pode excluir', 403);
  audit(req, 'entry_delete', r.rows[0].patient_id); res.json({ ok: true });
}));

app.post('/api/patients/:id/messages', auth, staff, wrap(async (req, res) => {
  const text = str(req.body.text, 2000); if (!text) return bad(res, 'Escreva a mensagem');
  await q('insert into messages(patient_id,author_id,role,text) values($1,$2,$3,$4)', [req.params.id, req.user.id, req.user.role, text]);
  await q('update messages set read_at=now() where patient_id=$1 and from_patient and read_at is null', [req.params.id]);
  audit(req, 'message_send', req.params.id); res.json({ ok: true });
}));

app.post('/api/patients/:id/tasks', auth, staff, wrap(async (req, res) => {
  const title = str(req.body.title, 200), role = STAFF.includes(req.body.role) ? req.body.role : req.user.role;
  if (!title) return bad(res, 'Escreva a tarefa');
  await q('insert into tasks(patient_id,title,role,due,author_id) values($1,$2,$3,$4,$5)', [req.params.id, title, role, isDate(req.body.due) ? req.body.due : null, req.user.id]);
  audit(req, 'task_create', req.params.id); res.json({ ok: true });
}));
app.patch('/api/tasks/:id', auth, staff, wrap(async (req, res) => {
  const done = !!req.body.done;
  const r = await q('update tasks set done=$1, done_by=case when $1 then $2::uuid end, done_at=case when $1 then now() end where id=$3 returning patient_id', [done, req.user.id, req.params.id]);
  if (r.rows[0]) audit(req, 'task_' + (done ? 'done' : 'reopen'), r.rows[0].patient_id); res.json({ ok: true });
}));
app.get('/api/tasks', auth, staff, wrap(async (req, res) => {
  const r = await q("select t.*, p.code from tasks t left join patients p on p.id=t.patient_id where not done and ($1='admin' or t.role=$1) order by due nulls last, created_at", [req.user.role]);
  res.json(r.rows);
}));

app.post('/api/patients/:id/flags', auth, staff, wrap(async (req, res) => {
  const text = str(req.body.text, 500), sev = ['crit', 'high', 'mod'].includes(req.body.sev) ? req.body.sev : 'mod';
  if (!text) return bad(res, 'Descreva o motivo');
  await q('insert into flags(patient_id,text,sev,role,author_id) values($1,$2,$3,$4,$5)', [req.params.id, text, sev, req.user.role, req.user.id]);
  audit(req, 'flag_create', req.params.id); res.json({ ok: true });
}));
app.patch('/api/flags/:id', auth, staff, wrap(async (req, res) => {
  const r = await q('update flags set resolved=$1, resolved_by=$2 where id=$3 returning patient_id', [!!req.body.resolved, req.user.id, req.params.id]);
  if (r.rows[0]) audit(req, 'flag_resolve', r.rows[0].patient_id); res.json({ ok: true });
}));

function cleanExercises(list) {
  return (Array.isArray(list) ? list : []).slice(0, 20).map(x => ({ name: str(x.name, 60), group: str(x.group, 20), sets: Math.min(10, Math.max(1, num(x.sets) || 3)), reps: str(String(x.reps ?? ''), 12) || '10', load: str(String(x.load ?? ''), 12), rest: Math.min(600, Math.max(0, num(x.rest) ?? 60)), notes: str(x.notes, 160) })).filter(x => x.name);
}
app.post('/api/patients/:id/workouts', auth, staff, wrap(async (req, res) => {
  const name = str(req.body.name, 40); if (!name) return bad(res, 'Dê um nome ao treino');
  const ex = cleanExercises(req.body.exercises); if (!ex.length) return bad(res, 'Adicione pelo menos um exercício');
  if (req.body.id && UUID.test(req.body.id)) await q('update workouts set name=$1, focus=$2, exercises=$3, updated_by=$4, updated_at=now() where id=$5 and patient_id=$6', [name, str(req.body.focus, 60), JSON.stringify(ex), req.user.id, req.body.id, req.params.id]);
  else await q('insert into workouts(patient_id,name,focus,exercises,position,updated_by) values($1,$2,$3,$4,(select coalesce(max(position),0)+1 from workouts where patient_id=$1),$5)', [req.params.id, name, str(req.body.focus, 60), JSON.stringify(ex), req.user.id]);
  audit(req, 'workout_save', req.params.id); res.json({ ok: true });
}));
app.delete('/api/workouts/:id', auth, staff, wrap(async (req, res) => {
  const r = await q('delete from workouts where id=$1 returning patient_id', [req.params.id]);
  if (r.rows[0]) audit(req, 'workout_delete', r.rows[0].patient_id); res.json({ ok: true });
}));

// ---------- gestão ----------
app.get('/api/staff', auth, admin, wrap(async (req, res) => {
  res.json((await q("select id,name,email,role,active,must_change,created_at from users where role<>'paciente' order by active desc, name")).rows);
}));
app.post('/api/staff', auth, admin, wrap(async (req, res) => {
  const email = str(req.body.email, 200).toLowerCase(), name = str(req.body.name, 80), role = req.body.role;
  if (!STAFF.includes(role)) return bad(res, 'Função inválida');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) return bad(res, 'Informe nome e e-mail');
  if ((await q('select 1 from users where email=$1', [email])).rows[0]) return bad(res, 'E-mail já cadastrado');
  const temp = crypto.randomBytes(6).toString('base64url');
  await q('insert into users(email,pass_hash,name,role,must_change) values($1,$2,$3,$4,true)', [email, await bcrypt.hash(temp, 11), name, role]);
  audit(req, 'staff_create', null, { email, role }); res.json({ tempPassword: temp });
}));
app.patch('/api/staff/:id', auth, admin, wrap(async (req, res) => {
  if (req.params.id === req.user.id) return bad(res, 'Você não pode alterar a própria conta aqui');
  const sets = [], vals = [];
  if (typeof req.body.active === 'boolean') { vals.push(req.body.active); sets.push('active=$' + vals.length); }
  if (STAFF.includes(req.body.role)) { vals.push(req.body.role); sets.push('role=$' + vals.length); }
  let temp = null;
  if (req.body.resetPassword) { temp = crypto.randomBytes(6).toString('base64url'); vals.push(await bcrypt.hash(temp, 11)); sets.push('pass_hash=$' + vals.length, 'must_change=true'); }
  if (!sets.length) return bad(res, 'Nada para alterar');
  vals.push(req.params.id);
  await q(`update users set ${sets.join(',')} where id=$${vals.length} and role<>'paciente'`, vals);
  if (req.body.active === false || temp) await q('delete from sessions where user_id=$1', [req.params.id]);
  audit(req, 'staff_update', null, { id: req.params.id, active: req.body.active, role: req.body.role, resetPassword: !!temp }); res.json({ ok: true, tempPassword: temp });
}));
app.get('/api/audit', auth, admin, wrap(async (req, res) => {
  res.json((await q('select a.action,a.at,a.ip,a.meta,u.name,u.role,p.code from audit a left join users u on u.id=a.user_id left join patients p on p.id=a.patient_id order by a.at desc limit 300')).rows);
}));

// ---------- paciente (modo esporte) ----------
app.get('/api/my', auth, patientOnly, wrap(async (req, res) => {
  const d = await loadPatient(req.patient.id, { dayLimit: 120 });
  const p = d.patient;
  res.json({
    patient: { code: p.code, goal: p.goal, startDate: p.start_date, status: p.status },
    days: d.days, workouts: d.workouts, messages: d.messages,
    measures: d.entries.filter(e => e.type !== 'note').map(e => ({ date: e.date, type: e.type, vals: e.vals, role: e.role })),
    latest: d.latest, latestAt: d.latestAt, hist: d.hist,
    alerts: d.alerts.filter(a => a.patientText).map(a => ({ sev: a.sev, text: a.patientText }))
  });
}));

const DAY_NUM = ['energia','humor','sonoQ','fome','agua','sono','min','pse','passos','peso','pas','pad','glicemia','series'];
app.put('/api/my/days/:date', auth, patientOnly, wrap(async (req, res) => {
  const date = req.params.date; if (!isDate(date) || date > maxDay()) return bad(res, 'Data inválida');
  const b = req.body || {}, data = {};
  for (const k of DAY_NUM) { const n = num(b[k]); if (n != null) data[k] = n; }
  if (['plano', 'parcial', 'fora'].includes(b.dieta)) data.dieta = b.dieta;
  if (['feito', 'parcial', 'nao', 'descanso'].includes(b.treino)) data.treino = b.treino;
  const tn = str(b.treinoNome, 40); if (tn) data.treinoNome = tn;
  data.sint = (Array.isArray(b.sint) ? b.sint : []).filter(s => typeof s === 'string').slice(0, 12);
  data.notas = str(b.notas, 1000);
  const red = isRedDay(data);
  await q('insert into days(patient_id,date,data,red,updated_at) values($1,$2,$3,$4,now()) on conflict(patient_id,date) do update set data=excluded.data, red=excluded.red, updated_at=now()', [req.patient.id, date, JSON.stringify(data), red]);
  audit(req, 'day_save', req.patient.id, { date, red });
  res.json({ ok: true, red });
}));

app.post('/api/my/messages', auth, patientOnly, wrap(async (req, res) => {
  const text = str(req.body.text, 1000); if (!text) return bad(res, 'Escreva a mensagem');
  await q("insert into messages(patient_id,author_id,role,text,from_patient) values($1,$2,'paciente',$3,true)", [req.patient.id, req.user.id, text]);
  await q('update messages set read_at=now() where patient_id=$1 and not from_patient and read_at is null', [req.patient.id]);
  res.json({ ok: true });
}));
app.post('/api/my/read', auth, patientOnly, wrap(async (req, res) => {
  await q('update messages set read_at=now() where patient_id=$1 and not from_patient and read_at is null', [req.patient.id]); res.json({ ok: true });
}));

// LGPD: o titular pode baixar todos os seus dados
app.get('/api/my/export', auth, patientOnly, wrap(async (req, res) => {
  const d = await loadPatient(req.patient.id, { dayLimit: 5000 });
  audit(req, 'data_export', req.patient.id);
  res.setHeader('Content-Disposition', 'attachment; filename="vitalis-meus-dados.json"');
  res.json({ exportedAt: new Date().toISOString(), account: { name: req.user.name, email: req.user.email, consentAt: req.user.consent_at, consentVersion: req.user.consent_version },
    patient: d.patient, days: d.days, measuresAndExams: d.entries.filter(e => e.type !== 'note'), messages: d.messages, workouts: d.workouts });
}));

app.use('/api', (req, res) => bad(res, 'Rota não encontrada', 404));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => { console.error(err); bad(res, 'Erro interno. Tente de novo.', 500); });

// ---------- inicialização ----------
function listen() {
  // Railway injeta PORT; também atende 3000/8080 para o caso de o domínio ter outra porta-alvo.
  const ports = [...new Set([Number(PORT), 3000, 8080])];
  for (const p of ports) {
    app.listen(p, () => console.log('Vitalis no ar na porta', p))
      .on('error', e => console.warn('Porta', p, 'indisponível:', e.code));
  }
}
async function initDb() {
  if (!dbInfo().configured) throw Object.assign(new Error('Variável DATABASE_URL vazia: em Variables use ${{Postgres.DATABASE_URL}} (nome exato do serviço do banco).'), { code: 'NO_DATABASE_URL' });
  STATE.step = 'conectando ao banco'; await q('select 1');
  STATE.step = 'criando tabelas'; await q(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  STATE.step = 'conta de gestão';
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = process.env;
  const hasAdmin = (await q("select 1 from users where role='admin' limit 1")).rows[0];
  if (!hasAdmin) {
    if (ADMIN_EMAIL && ADMIN_PASSWORD) { await q("insert into users(email,pass_hash,name,role,must_change) values($1,$2,$3,'admin',true)", [ADMIN_EMAIL.trim().toLowerCase(), await bcrypt.hash(ADMIN_PASSWORD, 11), ADMIN_NAME || 'Gestão']); console.log('Conta de gestão criada:', ADMIN_EMAIL); }
    else console.warn('Nenhuma conta de gestão: defina ADMIN_EMAIL e ADMIN_PASSWORD e reinicie.');
  }
  await q('delete from sessions where expires_at<now()');
}
async function boot() {
  listen();
  for (;;) {
    STATE.attempts++;
    try { await initDb(); STATE.ready = true; STATE.step = 'pronto'; STATE.error = null; console.log('Banco conectado. Sistema pronto.'); return; }
    catch (e) {
      STATE.error = `${e.code || ''} ${e.message}`.replace(/postgres(ql)?:\/\/[^\s]+/gi, '[url]').trim();
      console.error(`Falha ao preparar o banco (tentativa ${STATE.attempts}, etapa: ${STATE.step}):`, STATE.error);
      await new Promise(r => setTimeout(r, Math.min(30000, 3000 * STATE.attempts)));
    }
  }
}
if (require.main === module) boot();
module.exports = { app, boot, pool };
