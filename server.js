// Vitalis · servidor da plataforma VitaFlow 90D
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { Pool, types } = require('pg');
const { alertsFor, latestValues, isRedDay, triage } = require('./alerts');

types.setTypeParser(1082, v => v); // colunas date chegam como 'AAAA-MM-DD'

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const CONSENT_VERSION = '2026-12-v1';
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined, max: 10 });
// Modo demonstração: as requisições marcadas usam o schema "demo" (dados fictícios, isolados dos reais).
const { AsyncLocalStorage } = require('async_hooks');
const ALS = new AsyncLocalStorage();
const demoPool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined, max: 4 });
demoPool.on('connect', c => { c.query('set search_path to demo').catch(() => {}); });
demoPool.on('error', e => console.error('Conexão demo caiu:', e.code || e.message));
const isDemo = () => !!(ALS.getStore() || {}).demo;
const q = (t, p) => (isDemo() ? demoPool : pool).query(t, p);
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
app.use(express.json({ limit: '1mb' }));
app.get('/healthz', (req, res) => res.json({
  ok: STATE.ready, step: STATE.step, error: STATE.error, attempts: STATE.attempts, since: STATE.since,
  db: dbInfo(), admin: { email: !!process.env.ADMIN_EMAIL, password: !!process.env.ADMIN_PASSWORD },
  env: { NODE_ENV: process.env.NODE_ENV || null, PORT: process.env.PORT || null, node: process.version, commit: (process.env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 7) || null }
}));
app.use('/api', (req, res, next) => STATE.ready ? next() : bad(res, 'Sistema iniciando, tente de novo em instantes.', 503));
// Decide se a requisição é da demonstração (cookie vm=demo). Login e cadastro reais sempre saem da demo.
app.use((req, res, next) => {
  let demo = (req.headers.cookie || '').split(/; */).includes('vm=demo');
  if (demo && /^\/api\/(login|signup)$/.test(req.path)) { demo = false; res.clearCookie('vm', { path: '/' }); }
  ALS.run({ demo }, next);
});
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
  res.clearCookie('vs', { path: '/' }); res.clearCookie('vm', { path: '/' }); res.json({ ok: true });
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
  if (isDemo()) return bad(res, 'Cadastro indisponível na demonstração', 403);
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
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: ROLE_LABEL[u.role], mustChange: u.must_change, reg: u.reg, title: u.title, demo: isDemo() });
}));

app.post('/api/password', auth, wrap(async (req, res) => {
  if (isDemo()) return bad(res, 'Na demonstração não é possível trocar a senha', 403);
  const cur = String(req.body.current || ''), next = String(req.body.next || '');
  if (next.length < 8) return bad(res, 'A nova senha precisa ter pelo menos 8 caracteres');
  if (!(await bcrypt.compare(cur, req.user.pass_hash))) return bad(res, 'Senha atual incorreta');
  await q('update users set pass_hash=$1, must_change=false where id=$2', [await bcrypt.hash(next, 11), req.user.id]);
  await q('delete from sessions where user_id=$1 and token_hash<>$2', [req.user.id, sha(cookie(req, 'vs'))]);
  audit(req, 'password_change'); res.json({ ok: true });
}));

// ---------- carregamento de dados do paciente ----------
// Regras de alerta desligadas pela equipe clínica (cache em memória, recarregado ao alterar).
let RULES_OFF = null;
async function disabledRules(force) { if (!RULES_OFF || force) RULES_OFF = new Set((await q('select key from alert_rules where not active')).rows.map(r => r.key)); return RULES_OFF; }
async function alertOpts(pid, workoutsN) {
  const [meds, ls] = await Promise.all([q('select name from medications where patient_id=$1 and active', [pid]), q('select max(date) d from sessions_log where patient_id=$1', [pid])]);
  return { disabled: await disabledRules(), meds: meds.rows, lastSession: ls.rows[0].d, hasWorkouts: workoutsN > 0 };
}
async function loadPatient(pid, { dayLimit = 120 } = {}) {
  const p = (await q('select * from patients where id=$1', [pid])).rows[0];
  if (!p) return null;
  const [entries, days, messages, workouts, plan, sessions, appts, encs, exreq, meds, photos, reviews, states, recs] = await Promise.all([
    q('select e.*, u.name author from entries e left join users u on u.id=e.author_id where patient_id=$1 order by date desc, created_at desc limit 400', [pid]),
    q('select date,data,red,updated_at from days where patient_id=$1 order by date desc limit $2', [pid, dayLimit]),
    q('select m.*, u.name author from messages m left join users u on u.id=m.author_id where patient_id=$1 order by created_at desc limit 200', [pid]),
    q('select * from workouts where patient_id=$1 order by position, name', [pid]),
    q('select m.*, u.name author from meal_plans m left join users u on u.id=m.author_id where patient_id=$1', [pid]),
    q('select * from sessions_log where patient_id=$1 order by date desc, created_at desc limit 60', [pid]),
    q('select a.*, u.name pro_name, u.reg pro_reg from appointments a left join users u on u.id=a.professional_id where patient_id=$1 order by starts_at nulls last', [pid]),
    q('select e.*, u.name author, u.reg author_reg from encounters e left join users u on u.id=e.author_id where patient_id=$1 order by date desc, created_at desc limit 50', [pid]),
    q('select * from exam_requests where patient_id=$1 order by created_at desc', [pid]),
    q('select * from medications where patient_id=$1 order by active desc, created_at desc', [pid]),
    q('select id, kind, date, ref, created_at from photos where patient_id=$1 order by created_at desc limit 60', [pid]),
    q('select * from meal_reviews where patient_id=$1 order by date desc limit 100', [pid]),
    q('select s.*, u.name assigned_name from alert_states s left join users u on u.id=s.assigned_to where patient_id=$1', [pid]),
    q('select r.*, u.name author from records r left join users u on u.id=r.author_id where patient_id=$1 order by date desc, created_at desc limit 300', [pid])
  ]);
  const opts = await alertOpts(pid, workouts.rows.length);
  const alerts = alertsFor(p, entries.rows, days.rows, today(), opts);
  const st = Object.fromEntries(states.rows.map(r => [r.akey, r]));
  for (const a of alerts) { const x = st[a.akey]; a.assigned = x && x.assigned_to ? x.assigned_name : null; a.resolved = !!(x && x.resolved_at); }
  const lv = latestValues(entries.rows, days.rows);
  return { patient: p, entries: entries.rows, days: days.rows, messages: messages.rows, workouts: workouts.rows, mealPlan: plan.rows[0] || null, sessions: sessions.rows,
    appointments: appts.rows, encounters: encs.rows, examRequests: exreq.rows, medications: meds.rows, photos: photos.rows, mealReviews: reviews.rows, records: recs.rows,
    alerts, latest: lv.latest, latestAt: lv.at, hist: lv.hist };
}

// Adesão dos últimos 7 dias: média de check-in feito, refeições registradas e treino nos dias de treino.
function adherence(days, t) {
  const last = days.filter(d => d.date > new Date(new Date(t) - 7 * 864e5).toISOString().slice(0, 10));
  if (!last.length) return null;
  let sum = 0;
  for (const d of last) { const x = d.data || {}; const meals = x.meals ? Object.values(x.meals).filter(m => m && m.done).length : 0; const tasks = x.tasks ? Object.values(x.tasks).filter(Boolean).length : 0; sum += Math.min(1, 0.4 + Math.min(0.3, meals * 0.075) + Math.min(0.3, tasks * 0.06) + (x.dieta === 'plano' ? 0.15 : 0) + (x.treino === 'feito' ? 0.15 : 0)); }
  return Math.round(sum / 7 * 100);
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
  const off = await disabledRules();
  const wk = new Set((await q('select distinct patient_id from workouts')).rows.map(r => r.patient_id));
  const ls = Object.fromEntries((await q('select patient_id, max(date) d from sessions_log group by patient_id')).rows.map(r => [r.patient_id, r.d]));
  const resolvedKeys = new Set((await q('select patient_id, akey from alert_states where resolved_at is not null')).rows.map(r => r.patient_id + '|' + r.akey));
  const nextAp = Object.fromEntries((await q("select distinct on (patient_id) patient_id, starts_at, kind, role from appointments where starts_at > now() - interval '2 hours' and status in ('confirmada','solicitada') order by patient_id, starts_at")).rows.map(r => [r.patient_id, r]));
  const by = (rows, id) => rows.filter(r => r.patient_id === id);
  const cnt = (rows, id) => (rows.find(r => r.patient_id === id) || {}).n || 0;
  const t = today();
  res.json(ps.map(p => {
    const e = by(en.rows, p.id), d = by(dy.rows, p.id);
    const alerts = alertsFor(p, e, d, t, { disabled: off, hasWorkouts: wk.has(p.id), lastSession: ls[p.id] }).filter(a => !resolvedKeys.has(p.id + '|' + a.akey));
    const lv = latestValues(e, d);
    const lastDay = d.map(x => x.date).sort().pop() || null;
    return { id: p.id, code: p.code, initials: p.initials, goal: p.goal, status: p.status, startDate: p.start_date, linked: !!p.user_id, invite: p.invite_code,
      alerts, flags: cnt(fl.rows, p.id), tasks: cnt(tk.rows, p.id), unread: cnt(um.rows, p.id), lastDay, peso: lv.latest.peso ?? null, pesoIni: (lv.hist.peso || [])[0] ? lv.hist.peso[0].v : null, adesao: adherence(d, t), next: nextAp[p.id] || null };
  }));
}));

function patientBody(b) {
  const code = str(b.code, 20).toUpperCase(), initials = str(b.initials, 6).toUpperCase(), restrictions = str(b.restrictions, 300);
  if (!/^[A-Z0-9-]{3,20}$/.test(code)) return { err: 'Código: use letras, números e hífen (ex.: VF-001)' };
  if (!/^[A-ZÀ-Ú. ]{1,6}$/.test(initials)) return { err: 'Use só as iniciais (até 6 letras)' };
  if (IDENT.test(restrictions)) return { err: 'Remova CPF, telefone ou e-mail das observações' };
  const status = ['ativo', 'pausado', 'concluido'].includes(b.status) ? b.status : 'ativo';
  return { code, initials, restrictions, status, sex: ['F', 'M'].includes(b.sex) ? b.sex : null, age: num(b.age), height: num(b.height), allergies: str(b.allergies, 200), goal: str(b.goal, 40) || null, start: isDate(b.startDate) ? b.startDate : today() };
}

app.post('/api/patients', auth, staff, wrap(async (req, res) => {
  const v = patientBody(req.body); if (v.err) return bad(res, v.err);
  if ((await q('select 1 from patients where code=$1', [v.code])).rows[0]) return bad(res, 'Já existe um paciente com este código');
  const r = await q('insert into patients(code,initials,sex,age,goal,start_date,restrictions,status,invite_code,created_by,height_cm,allergies) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id, invite_code',
    [v.code, v.initials, v.sex, v.age, v.goal, v.start, v.restrictions, v.status, inviteCode(), req.user.id, v.height, v.allergies]);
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
  const v = patientBody({ ...cur, startDate: cur.start_date, height: cur.height_cm, ...req.body, code: cur.code }); if (v.err) return bad(res, v.err);
  await q('update patients set initials=$1,sex=$2,age=$3,goal=$4,start_date=$5,restrictions=$6,status=$7,height_cm=$8,allergies=$9 where id=$10', [v.initials, v.sex, v.age, v.goal, v.start, v.restrictions, v.status, v.height, v.allergies, req.params.id]);
  audit(req, 'patient_update', req.params.id); res.json({ ok: true });
}));

app.post('/api/patients/:id/invite', auth, staff, wrap(async (req, res) => {
  const r = await q('update patients set invite_code=$1 where id=$2 and user_id is null returning invite_code', [inviteCode(), req.params.id]);
  if (!r.rows[0]) return bad(res, 'Paciente já tem conta vinculada');
  audit(req, 'invite_new', req.params.id); res.json(r.rows[0]);
}));

const VAL_KEYS = ['peso','gordura','massaMagra','cintura','quadril','pas','pad','fc','glicemia','hba1c','insulina','homa','ct','ldl','hdl','tg','tgo','tgp','ggt','creat','tfge','ureia','hb','ferritina','tsh','t4l','vitd','b12','pcr'];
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
  res.json((await q("select id,name,email,role,active,must_change,created_at,reg,title from users where role<>'paciente' order by active desc, name")).rows);
}));
app.post('/api/staff', auth, admin, wrap(async (req, res) => {
  const email = str(req.body.email, 200).toLowerCase(), name = str(req.body.name, 80), role = req.body.role;
  if (!STAFF.includes(role)) return bad(res, 'Função inválida');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) return bad(res, 'Informe nome e e-mail');
  if ((await q('select 1 from users where email=$1', [email])).rows[0]) return bad(res, 'E-mail já cadastrado');
  const temp = crypto.randomBytes(6).toString('base64url');
  await q('insert into users(email,pass_hash,name,role,must_change,reg,title) values($1,$2,$3,$4,true,$5,$6)', [email, await bcrypt.hash(temp, 11), name, role, str(req.body.reg, 40) || null, str(req.body.title, 60) || null]);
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
  const team = (await q("select id,name,role,reg,title from users where active and role in ('medico','nutri','personal') order by role, name")).rows;
  res.json({
    patient: { id: p.id, code: p.code, goal: p.goal, startDate: p.start_date, status: p.status, restrictions: p.restrictions, plan: p.plan || {}, sex: p.sex },
    days: d.days, workouts: d.workouts, messages: d.messages, sessions: d.sessions,
    mealPlan: d.mealPlan && d.mealPlan.sent_at ? { version: d.mealPlan.version, data: d.mealPlan.data, author: d.mealPlan.author, sentAt: d.mealPlan.sent_at } : null,
    appointments: d.appointments.filter(a => a.status !== 'cancelada').map(a => ({ id: a.id, role: a.role, kind: a.kind, startsAt: a.starts_at, modality: a.modality, status: a.status, videoUrl: a.video_url, pre: a.pre, summary: a.summary, pro: a.pro_name, proReg: a.pro_reg })),
    examRequests: d.examRequests, medications: d.medications.filter(m => m.active), photos: d.photos, mealReviews: d.mealReviews, team,
    measures: d.entries.filter(e => e.type !== 'note').map(e => ({ date: e.date, type: e.type, vals: e.vals, role: e.role })),
    latest: d.latest, latestAt: d.latestAt, hist: d.hist,
    alerts: d.alerts.filter(a => a.patientText).map(a => ({ sev: a.sev, text: a.patientText }))
  });
}));

const DAY_NUM = ['energia','humor','sonoQ','fome','agua','sono','min','pse','passos','peso','pas','pad','glicemia','series'];
const smallObj = (o, maxKeys = 40) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).slice(0, maxKeys)) : {});
function cleanMeals(m) {
  const out = {};
  for (const [k, v] of Object.entries(smallObj(m, 12))) {
    if (!/^[\w-]{1,40}$/.test(k) || !v || typeof v !== 'object') continue;
    const choice = {}; for (const [g, i] of Object.entries(smallObj(v.choice, 12))) { const n = num(i); if (n != null) choice[str(g, 20)] = n; }
    out[k] = { done: !!v.done, choice, fome: num(v.fome), sac: num(v.sac), nota: str(v.nota, 500), photo: typeof v.photo === 'string' && /^[0-9a-f-]{36}$/i.test(v.photo) ? v.photo : null, at: str(v.at, 30) || null };
  }
  return out;
}
const boolMap = o => Object.fromEntries(Object.entries(smallObj(o, 40)).filter(([k]) => /^[\w:-]{1,60}$/.test(k)).map(([k, v]) => [k, !!v]));
app.put('/api/my/days/:date', auth, patientOnly, wrap(async (req, res) => {
  const date = req.params.date; if (!isDate(date) || date > maxDay()) return bad(res, 'Data inválida');
  const b = req.body || {}, data = {};
  for (const k of DAY_NUM) { const n = num(b[k]); if (n != null) data[k] = n; }
  if (['plano', 'parcial', 'fora'].includes(b.dieta)) data.dieta = b.dieta;
  if (['feito', 'parcial', 'nao', 'descanso'].includes(b.treino)) data.treino = b.treino;
  const tn = str(b.treinoNome, 40); if (tn) data.treinoNome = tn;
  data.sint = (Array.isArray(b.sint) ? b.sint : []).filter(s => typeof s === 'string').slice(0, 16);
  data.notas = str(b.notas, 1000);
  if (b.meals) data.meals = cleanMeals(b.meals);
  if (b.tasks) data.tasks = boolMap(b.tasks);
  if (b.meds) data.meds = boolMap(b.meds);
  if (b.checkin) data.checkin = str(b.checkin, 30);
  const tr = triage(data); if (b.checkin) data.triage = tr.level;
  const red = isRedDay(data);
  await q('insert into days(patient_id,date,data,red,updated_at) values($1,$2,$3,$4,now()) on conflict(patient_id,date) do update set data=excluded.data, red=excluded.red, updated_at=now()', [req.patient.id, date, JSON.stringify(data), red]);
  audit(req, 'day_save', req.patient.id, { date, red });
  res.json({ ok: true, red, triage: tr });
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
    patient: d.patient, days: d.days, measuresAndExams: d.entries.filter(e => e.type !== 'note'), messages: d.messages, workouts: d.workouts,
    mealPlan: d.mealPlan, trainingSessions: d.sessions, appointments: d.appointments, examRequests: d.examRequests, medications: d.medications, clinicalRecords: d.records });
}));

const DEMO = require('./demo')({ app, ALS, demoPool, q, wrap, bad, startSession, cookie, PROD });
require('./v2')(app, { q, pool, auth, staff, admin, patientOnly, wrap, bad, audit, str, num, isDate, today, maxDay, IDENT, UUID, loadPatient, disabledRules, STAFF });
require('./records')(app, { q, auth, staff, wrap, bad, audit, num, isDate, IDENT, VAL_KEYS });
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
function startDemo() {
  const run = () => DEMO.reset().catch(e => console.error('Falha ao preparar a demonstração:', e.message));
  run(); setInterval(run, 6 * 3600e3).unref();
}
async function boot() {
  listen();
  for (;;) {
    STATE.attempts++;
    try { await initDb(); startDemo(); STATE.ready = true; STATE.step = 'pronto'; STATE.error = null; console.log('Banco conectado. Sistema pronto.'); return; }
    catch (e) {
      STATE.error = `${e.code || ''} ${e.message}`.replace(/postgres(ql)?:\/\/[^\s]+/gi, '[url]').trim();
      console.error(`Falha ao preparar o banco (tentativa ${STATE.attempts}, etapa: ${STATE.step}):`, STATE.error);
      await new Promise(r => setTimeout(r, Math.min(30000, 3000 * STATE.attempts)));
    }
  }
}
if (require.main === module) boot();
module.exports = { app, boot, pool };
