// Vitalis · rotas do protótipo completo: nutrição, treino, consultas, atendimento, exames, medicações e alertas.
const crypto = require('crypto');
const { RULES } = require('./alerts');

module.exports = (app, X) => {
  const { q, auth, staff, patientOnly, wrap, bad, audit, str, num, isDate, today, IDENT, UUID, loadPatient, disabledRules } = X;
  const clinical = (req, res, next) => (['admin', 'medico'].includes(req.user.role) ? next() : bad(res, 'Só médico ou gestão', 403));
  const exists = async id => (await q('select 1 from patients where id=$1', [id])).rows[0];
  const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const ts = v => (typeof v === 'string' && !isNaN(new Date(v)) ? new Date(v).toISOString() : null);
  const jitsi = () => 'https://meet.jit.si/vitalis-' + crypto.randomBytes(9).toString('base64url');
  const noIdent = (...t) => t.some(x => x && IDENT.test(x));

  // ---------------- perfil profissional ----------------
  app.patch('/api/me/profile', auth, staff, wrap(async (req, res) => {
    await q('update users set reg=$1, title=$2 where id=$3', [str(req.body.reg, 40) || null, str(req.body.title, 60) || null, req.user.id]);
    res.json({ ok: true });
  }));
  app.patch('/api/staff/:id/profile', auth, X.admin, wrap(async (req, res) => {
    await q("update users set reg=$1, title=$2, name=coalesce(nullif($3,''),name) where id=$4 and role<>'paciente'", [str(req.body.reg, 40) || null, str(req.body.title, 60) || null, str(req.body.name, 80), req.params.id]);
    res.json({ ok: true });
  }));

  // ---------------- plano do programa (fase, hábitos, metas) ----------------
  app.put('/api/patients/:id/plan', auth, staff, wrap(async (req, res) => {
    if (!(await exists(req.params.id))) return bad(res, 'Não encontrado', 404);
    const b = req.body || {};
    const plan = {
      phase: str(b.phase, 60) || null,
      habits: arr(b.habits, 8).map(h => ({ id: str(h.id, 20) || crypto.randomBytes(4).toString('hex'), title: str(h.title, 60), detail: str(h.detail, 100) })).filter(h => h.title),
      waterGlasses: Math.min(20, Math.max(4, num(b.waterGlasses) || 10)), glassMl: Math.min(600, Math.max(150, num(b.glassMl) || 250)),
      sleepTarget: Math.min(10, Math.max(5, num(b.sleepTarget) || 7.5))
    };
    await q('update patients set plan=$1 where id=$2', [plan, req.params.id]);
    audit(req, 'plan_save', req.params.id); res.json({ ok: true });
  }));

  // ---------------- plano alimentar ----------------
  const n1 = v => { const n = num(v); return n == null ? null : Math.round(n * 10) / 10; };
  function cleanMealPlan(b) {
    const calc = b.calc && typeof b.calc === 'object' ? Object.fromEntries(['peso', 'altura', 'idade', 'fator', 'deficit', 'protKg', 'gordKg', 'tmb', 'get', 'kcal', 'prot', 'carb', 'gord'].map(k => [k, n1(b.calc[k])]).concat([['sexo', b.calc.sexo === 'M' ? 'M' : 'F']])) : null;
    const meals = arr(b.meals, 10).map((m, i) => ({
      id: /^[\w-]{1,40}$/.test(m.id || '') ? m.id : 'm' + crypto.randomBytes(3).toString('hex') + i,
      time: str(m.time, 5), name: str(m.name, 40) || 'Refeição',
      items: arr(m.items, 20).map(x => ({ food: str(x.food, 60), qty: str(x.qty, 30), g: n1(x.g), fid: str(x.fid, 12) || null, kcal: n1(x.kcal), prot: n1(x.prot), carb: n1(x.carb), gord: n1(x.gord), fib: n1(x.fib) })).filter(x => x.food),
      groups: arr(m.groups, 6).map(g => ({ name: str(g.name, 30), options: arr(g.options, 8).map(o => ({ label: str(o.label, 60), kcal: n1(o.kcal), prot: n1(o.prot) })).filter(o => o.label) })).filter(g => g.name && g.options.length),
      free: str(m.free, 160), note: str(m.note, 300)
    }));
    return { calc, meals, kcal: n1(b.kcal), prot: n1(b.prot), carb: n1(b.carb), gord: n1(b.gord), notes: str(b.notes, 1500), shopping: str(b.shopping, 2000) };
  }
  app.put('/api/patients/:id/meal-plan', auth, staff, wrap(async (req, res) => {
    if (!(await exists(req.params.id))) return bad(res, 'Não encontrado', 404);
    const data = cleanMealPlan(req.body.data || {});
    if (noIdent(data.notes)) return bad(res, 'Remova CPF, telefone ou e-mail das orientações');
    const send = !!req.body.send;
    await q(`insert into meal_plans(patient_id,version,data,author_id,sent_at,updated_at) values($1,1,$2,$3,${send ? 'now()' : 'null'},now())
      on conflict(patient_id) do update set data=excluded.data, author_id=excluded.author_id, updated_at=now()${send ? ', sent_at=now(), version=meal_plans.version+(case when meal_plans.sent_at is null then 0 else 1 end)' : ''}`, [req.params.id, data, req.user.id]);
    audit(req, send ? 'meal_plan_send' : 'meal_plan_save', req.params.id); res.json({ ok: true });
  }));
  app.put('/api/patients/:id/meal-reviews', auth, staff, wrap(async (req, res) => {
    const b = req.body || {}; if (!isDate(b.date) || !/^[\w-]{1,40}$/.test(b.mealId || '')) return bad(res, 'Dados inválidos');
    const rating = ['plano', 'parcial', 'fora'].includes(b.rating) ? b.rating : null;
    await q('insert into meal_reviews(patient_id,date,meal_id,rating,comment,author_id) values($1,$2,$3,$4,$5,$6) on conflict(patient_id,date,meal_id) do update set rating=excluded.rating, comment=excluded.comment, author_id=excluded.author_id, created_at=now()',
      [req.params.id, b.date, b.mealId, rating, str(b.comment, 500) || null, req.user.id]);
    audit(req, 'meal_review', req.params.id); res.json({ ok: true });
  }));

  // ---------------- treino (montador) ----------------
  function cleanEx(list) {
    return arr(list, 20).map(x => ({ name: str(x.name, 60), group: str(x.group, 20), sets: Math.min(10, Math.max(1, num(x.sets) || 3)), reps: str(String(x.reps ?? ''), 12) || '10', load: str(String(x.load ?? ''), 16), rest: Math.min(600, Math.max(0, num(x.rest) ?? 60)),
      notes: str(x.notes, 200), cadence: str(x.cadence, 20), adapt: str(x.adapt, 200), media: /^https:\/\/[^\s"'<>]{4,300}$/.test(x.media || '') ? x.media : '' })).filter(x => x.name);
  }
  app.post('/api/patients/:id/workouts2', auth, staff, wrap(async (req, res) => {
    const b = req.body || {}; const name = str(b.name, 40); if (!name) return bad(res, 'Dê um nome ao treino');
    const ex = cleanEx(b.exercises); if (!ex.length) return bad(res, 'Adicione pelo menos um exercício');
    const days = arr(b.days, 7).map(Number).filter(n => n >= 0 && n <= 6);
    const vals = [name, str(b.focus, 60), JSON.stringify(ex), req.user.id, JSON.stringify(days), str(b.note, 600) || null, str(b.progression, 120) || null, !!b.publish];
    if (b.id && UUID.test(b.id)) await q('update workouts set name=$1, focus=$2, exercises=$3, updated_by=$4, days=$5, note=$6, progression=$7, published_at=case when $8 then now() else published_at end, updated_at=now() where id=$9 and patient_id=$10', [...vals, b.id, req.params.id]);
    else await q('insert into workouts(patient_id,name,focus,exercises,updated_by,days,note,progression,published_at,position) values($9,$1,$2,$3,$4,$5,$6,$7,case when $8 then now() end,(select coalesce(max(position),0)+1 from workouts where patient_id=$9))', [...vals, req.params.id]);
    audit(req, 'workout_save', req.params.id); res.json({ ok: true });
  }));

  // ---------------- sessões de treino do paciente ----------------
  app.post('/api/my/sessions', auth, patientOnly, wrap(async (req, res) => {
    const b = req.body || {}; const date = isDate(b.date) ? b.date : today();
    const sets = arr(b.sets, 200).map(s => ({ ex: num(s.ex), set: num(s.set), reps: num(s.reps), load: num(s.load), done: !!s.done })).filter(s => s.ex != null);
    await q('insert into sessions_log(patient_id,date,workout_id,name,sets,pse,minutes) values($1,$2,$3,$4,$5,$6,$7)', [req.patient.id, date, UUID.test(b.workoutId || '') ? b.workoutId : null, str(b.name, 40), JSON.stringify(sets), num(b.pse), num(b.minutes)]);
    audit(req, 'session_save', req.patient.id); res.json({ ok: true });
  }));

  // ---------------- fotos (refeições, exames) ----------------
  app.post('/api/my/photos', auth, patientOnly, wrap(async (req, res) => {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(req.body.dataUrl || '');
    if (!m) return bad(res, 'Envie uma imagem JPG, PNG ou WebP');
    const buf = Buffer.from(m[2], 'base64'); if (buf.length > 700e3) return bad(res, 'Imagem grande demais');
    const kind = ['meal', 'exam'].includes(req.body.kind) ? req.body.kind : 'meal';
    const r = await q('insert into photos(patient_id,kind,date,ref,mime,data) values($1,$2,$3,$4,$5,$6) returning id', [req.patient.id, kind, isDate(req.body.date) ? req.body.date : today(), str(req.body.ref, 60) || null, m[1], buf]);
    audit(req, 'photo_upload', req.patient.id, { kind }); res.json({ id: r.rows[0].id });
  }));
  app.get('/api/photos/:id', auth, wrap(async (req, res) => {
    const r = (await q('select p.*, pa.user_id owner from photos p join patients pa on pa.id=p.patient_id where p.id=$1', [req.params.id])).rows[0];
    if (!r || !(X.STAFF.includes(req.user.role) || r.owner === req.user.id)) return bad(res, 'Não encontrado', 404);
    if (req.user.role !== 'paciente') audit(req, 'photo_view', r.patient_id);
    res.setHeader('Content-Type', r.mime); res.setHeader('Cache-Control', 'private, max-age=86400'); res.end(r.data);
  }));

  // ---------------- consultas (agenda) ----------------
  const APPT_STATUS = ['solicitada', 'confirmada', 'realizada', 'cancelada'];
  app.get('/api/appointments', auth, staff, wrap(async (req, res) => {
    const from = isDate(req.query.from) ? req.query.from : today();
    const r = await q(`select a.*, p.code, p.initials, u.name pro_name from appointments a join patients p on p.id=a.patient_id left join users u on u.id=a.professional_id
      where (a.starts_at >= $1::date - interval '1 day' or (a.status='solicitada')) and a.status<>'cancelada' order by a.starts_at nulls first limit 300`, [from]);
    res.json(r.rows);
  }));
  app.post('/api/patients/:id/appointments', auth, staff, wrap(async (req, res) => {
    if (!(await exists(req.params.id))) return bad(res, 'Não encontrado', 404);
    const b = req.body || {}; const at = ts(b.startsAt); if (!at) return bad(res, 'Informe data e hora');
    const role = X.STAFF.includes(b.role) && b.role !== 'admin' ? b.role : (req.user.role === 'admin' ? 'medico' : req.user.role);
    const pro = UUID.test(b.professionalId || '') ? b.professionalId : (req.user.role === role ? req.user.id : null);
    const modality = b.modality === 'presencial' ? 'presencial' : 'video';
    const r = await q('insert into appointments(patient_id,role,professional_id,kind,starts_at,modality,status,video_url) values($1,$2,$3,$4,$5,$6,$7,$8) returning id',
      [req.params.id, role, pro, str(b.kind, 60) || 'Consulta', at, modality, 'confirmada', modality === 'video' ? jitsi() : null]);
    audit(req, 'appt_create', req.params.id); res.json({ id: r.rows[0].id });
  }));
  app.patch('/api/appointments/:id', auth, staff, wrap(async (req, res) => {
    const a = (await q('select * from appointments where id=$1', [req.params.id])).rows[0]; if (!a) return bad(res, 'Não encontrado', 404);
    const b = req.body || {};
    const status = APPT_STATUS.includes(b.status) ? b.status : a.status;
    const at = b.startsAt ? ts(b.startsAt) : a.starts_at;
    const modality = ['video', 'presencial'].includes(b.modality) ? b.modality : a.modality;
    const pro = UUID.test(b.professionalId || '') ? b.professionalId : (a.professional_id || (a.role === req.user.role ? req.user.id : null));
    await q('update appointments set status=$1, starts_at=$2, modality=$3, professional_id=$4, kind=coalesce(nullif($5,\'\'),kind), video_url=case when $3=\'video\' then coalesce(video_url,$6) else null end where id=$7',
      [status, at, modality, pro, str(b.kind, 60), jitsi(), req.params.id]);
    audit(req, 'appt_update', a.patient_id, { status }); res.json({ ok: true });
  }));
  // paciente: pede agendamento e responde a pré-consulta
  app.post('/api/my/appointments', auth, patientOnly, wrap(async (req, res) => {
    const role = ['medico', 'nutri', 'personal'].includes(req.body.role) ? req.body.role : 'medico';
    const open = (await q("select 1 from appointments where patient_id=$1 and role=$2 and status='solicitada'", [req.patient.id, role])).rows[0];
    if (open) return bad(res, 'Você já tem um pedido em aberto com esse profissional');
    await q("insert into appointments(patient_id,role,kind,status,requested_by_patient,pre) values($1,$2,$3,'solicitada',true,$4)", [req.patient.id, role, { medico: 'Consulta médica', nutri: 'Consulta de nutrição', personal: 'Avaliação física' }[role], { pref: str(req.body.pref, 200) }]);
    await q("insert into tasks(patient_id,title,role) values($1,$2,$3)", [req.patient.id, 'Agendar consulta pedida pelo paciente' + (req.body.pref ? ': ' + str(req.body.pref, 120) : ''), role]);
    audit(req, 'appt_request', req.patient.id); res.json({ ok: true });
  }));
  app.patch('/api/my/appointments/:id/pre', auth, patientOnly, wrap(async (req, res) => {
    const a = (await q('select * from appointments where id=$1 and patient_id=$2', [req.params.id, req.patient.id])).rows[0]; if (!a) return bad(res, 'Não encontrado', 404);
    const b = req.body || {};
    if (a.modality === 'video' && !b.consent) return bad(res, 'Para a teleconsulta é preciso aceitar o termo de telemedicina');
    const pre = { ...a.pre, goal: str(b.goal, 600), medChange: b.medChange === true ? true : b.medChange === false ? false : null, medText: str(b.medText, 300), newSymptom: str(b.newSymptom, 600), photos: arr(b.photos, 6).filter(x => /^[0-9a-f-]{36}$/i.test(x)), consentAt: b.consent ? new Date().toISOString() : null, answeredAt: new Date().toISOString() };
    await q('update appointments set pre=$1 where id=$2', [pre, a.id]);
    audit(req, 'preconsult', req.patient.id); res.json({ ok: true });
  }));

  // ---------------- atendimento (SOAP, prescrição, exames, encaminhamentos) ----------------
  app.post('/api/patients/:id/encounters', auth, staff, wrap(async (req, res) => {
    if (!(await exists(req.params.id))) return bad(res, 'Não encontrado', 404);
    const b = req.body || {};
    const d = {
      kind: str(b.kind, 60) || 'Consulta', s: str(b.s, 4000), o: str(b.o, 4000), a: str(b.a, 4000), p: str(b.p, 4000),
      cid: arr(b.cid, 10).map(c => str(c, 80)).filter(Boolean),
      vitals: Object.fromEntries(['peso', 'altura', 'pas', 'pad', 'fc', 'cintura'].map(k => [k, num((b.vitals || {})[k])]).filter(([, v]) => v != null)),
      rx: arr(b.rx, 15).map(x => ({ name: str(x.name, 80), dose: str(x.dose, 160) })).filter(x => x.name),
      exams: arr(b.exams, 30).map(x => str(x, 40)).filter(Boolean),
      referrals: arr(b.referrals, 6).map(x => ({ to: str(x.to, 40), msg: str(x.msg, 400) })).filter(x => x.to),
      orient: arr(b.orient, 10).map(x => str(x, 300)).filter(Boolean), nextReturn: str(b.nextReturn, 60), minutes: num(b.minutes)
    };
    if (noIdent(d.s, d.o, d.a, d.p)) return bad(res, 'Remova CPF, telefone ou e-mail do texto');
    const apptId = UUID.test(b.appointmentId || '') ? b.appointmentId : null;
    const enc = (await q('insert into encounters(patient_id,appointment_id,author_id,role,date,data,finished_at) values($1,$2,$3,$4,$5,$6,now()) returning id', [req.params.id, apptId, req.user.id, req.user.role, today(), d])).rows[0];
    const pid = req.params.id;
    // nota de evolução compartilhada com a equipe
    const resumo = [d.a && 'Avaliação: ' + d.a, d.p && 'Plano: ' + d.p].filter(Boolean).join('\n') || d.kind;
    await q("insert into entries(patient_id,type,date,role,author_id,text,vals) values($1,'note',$2,$3,$4,$5,$6)", [pid, today(), req.user.role, req.user.id, `[${d.kind}] ${resumo}`.slice(0, 4000), d.vitals]);
    if (d.exams.length) await q('insert into exam_requests(patient_id,encounter_id,items,due,prep,author_id) values($1,$2,$3,$4,$5,$6)', [pid, enc.id, JSON.stringify(d.exams), isDate(b.examDue) ? b.examDue : null, str(b.examPrep, 300) || 'Jejum de 8 a 12 h; evite álcool e treino intenso na véspera.', req.user.id]);
    for (const x of d.rx) await q('insert into medications(patient_id,name,dose,author_id) values($1,$2,$3,$4)', [pid, x.name, x.dose, req.user.id]);
    const roleOf = { 'Nutricionista da equipe': 'nutri', 'Personal da equipe': 'personal' };
    for (const r of d.referrals) await q('insert into tasks(patient_id,title,role,author_id) values($1,$2,$3,$4)', [pid, `Encaminhamento (${r.to}): ${r.msg || 'ver atendimento'}`.slice(0, 200), roleOf[r.to] || 'admin', req.user.id]);
    if (apptId) await q("update appointments set status='realizada', summary=$1 where id=$2 and patient_id=$3", [{ orient: d.orient, rx: d.rx, exams: d.exams, nextReturn: d.nextReturn, minutes: d.minutes, encounterId: enc.id, at: new Date().toISOString() }, apptId, pid]);
    audit(req, 'encounter_finish', pid); res.json({ id: enc.id });
  }));

  // ---------------- pedidos de exame ----------------
  app.patch('/api/exam-requests/:id', auth, staff, wrap(async (req, res) => {
    const st = ['pendente', 'agendado', 'coletado', 'cancelado'].includes(req.body.status) ? req.body.status : null; if (!st) return bad(res, 'Situação inválida');
    const r = await q('update exam_requests set status=$1 where id=$2 returning patient_id', [st, req.params.id]);
    if (r.rows[0]) audit(req, 'exam_request_update', r.rows[0].patient_id); res.json({ ok: true });
  }));
  app.patch('/api/my/exam-requests/:id', auth, patientOnly, wrap(async (req, res) => {
    const when = str(req.body.scheduled, 60); if (!when) return bad(res, 'Informe quando vai coletar');
    await q("update exam_requests set scheduled=$1, status='agendado' where id=$2 and patient_id=$3", [when, req.params.id, req.patient.id]);
    audit(req, 'exam_schedule', req.patient.id); res.json({ ok: true });
  }));

  // ---------------- medicações ----------------
  app.post('/api/patients/:id/medications', auth, staff, wrap(async (req, res) => {
    const name = str(req.body.name, 80); if (!name) return bad(res, 'Informe a medicação');
    await q('insert into medications(patient_id,name,dose,schedule,author_id) values($1,$2,$3,$4,$5)', [req.params.id, name, str(req.body.dose, 160), str(req.body.schedule, 80), req.user.id]);
    audit(req, 'med_create', req.params.id); res.json({ ok: true });
  }));
  app.patch('/api/medications/:id', auth, staff, wrap(async (req, res) => {
    const r = await q('update medications set active=$1 where id=$2 returning patient_id', [!!req.body.active, req.params.id]);
    if (r.rows[0]) audit(req, 'med_update', r.rows[0].patient_id); res.json({ ok: true });
  }));

  // ---------------- central de alertas ----------------
  app.get('/api/alerts', auth, staff, wrap(async (req, res) => {
    const ps = (await q("select id from patients where status='ativo'")).rows;
    const out = [];
    for (const p of ps) {
      const d = await loadPatient(p.id, { dayLimit: 30 });
      for (const a of d.alerts) if (!a.resolved) out.push({ ...a, patientId: p.id, code: d.patient.code, initials: d.patient.initials });
      for (const f of (await q("select f.*, u.name author from flags f left join users u on u.id=f.author_id where patient_id=$1 and not resolved", [p.id])).rows)
        out.push({ flagId: f.id, sev: f.sev, cond: 'Sinalizado pela equipe', text: f.text, notify: 'Equipe', conduct: `Sinalizado por ${f.author || ''}.`, patientId: p.id, code: d.patient.code, initials: d.patient.initials, akey: 'flag:' + f.id });
    }
    const order = { crit: 0, high: 1, mod: 2 };
    out.sort((a, b) => order[a.sev] - order[b.sev]);
    res.json(out);
  }));
  app.post('/api/alerts/state', auth, staff, wrap(async (req, res) => {
    const b = req.body || {}; if (!UUID.test(b.patientId || '') || !b.akey) return bad(res, 'Dados inválidos');
    const akey = str(b.akey, 300);
    if (b.action === 'assign') await q('insert into alert_states(patient_id,akey,assigned_to) values($1,$2,$3) on conflict(patient_id,akey) do update set assigned_to=excluded.assigned_to', [b.patientId, akey, req.user.id]);
    else if (b.action === 'resolve') await q('insert into alert_states(patient_id,akey,resolved_by,resolved_at) values($1,$2,$3,now()) on conflict(patient_id,akey) do update set resolved_by=excluded.resolved_by, resolved_at=now()', [b.patientId, akey, req.user.id]);
    else return bad(res, 'Ação inválida');
    audit(req, 'alert_' + b.action, b.patientId); res.json({ ok: true });
  }));
  app.get('/api/alert-rules', auth, staff, wrap(async (req, res) => {
    const off = await disabledRules(true);
    res.json(RULES.map(r => ({ ...r, active: !off.has(r.key) })));
  }));
  app.patch('/api/alert-rules/:key', auth, staff, clinical, wrap(async (req, res) => {
    if (!RULES.some(r => r.key === req.params.key)) return bad(res, 'Regra não encontrada', 404);
    await q('insert into alert_rules(key,active,updated_by,updated_at) values($1,$2,$3,now()) on conflict(key) do update set active=excluded.active, updated_by=excluded.updated_by, updated_at=now()', [req.params.key, !!req.body.active, req.user.id]);
    await disabledRules(true); audit(req, 'rule_update', null, { key: req.params.key, active: !!req.body.active }); res.json({ ok: true });
  }));

  // ---------------- caixa de mensagens ----------------
  app.get('/api/inbox', auth, staff, wrap(async (req, res) => {
    const r = await q(`select p.id, p.code, p.initials, m.text, m.created_at, m.from_patient, m.role,
      (select count(*)::int from messages x where x.patient_id=p.id and x.from_patient and x.read_at is null) unread
      from patients p join lateral (select * from messages where patient_id=p.id order by created_at desc limit 1) m on true order by unread desc, m.created_at desc`);
    res.json(r.rows);
  }));
};
