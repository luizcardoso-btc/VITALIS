// Vitalis · modo demonstração.
// Usa um schema separado ("demo") no mesmo Postgres: nenhuma consulta da demonstração enxerga dados reais.
// Os dados são fictícios e voltam ao estado inicial a cada 6 horas (e a cada reinício do servidor).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const ROLES = { paciente: 'aluno@demo.vitalis', medico: 'medico@demo.vitalis', nutri: 'nutri@demo.vitalis', personal: 'personal@demo.vitalis', admin: 'gestao@demo.vitalis' };

module.exports = function setupDemo({ app, ALS, demoPool, q, wrap, bad, startSession, cookie, PROD }) {
  const inDemo = fn => ALS.run({ demo: true }, fn);
  let ready = false;

  async function reset() {
    await demoPool.query('drop schema if exists demo cascade');
    await demoPool.query('create schema demo');
    await inDemo(async () => {
      await q(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
      await seed(q);
    });
    ready = true;
    console.log('Demonstração pronta (dados fictícios recriados).');
  }

  app.post('/api/demo/start', wrap(async (req, res) => {
    if (!ready) return bad(res, 'A demonstração está sendo preparada. Tente em alguns segundos.', 503);
    const role = Object.keys(ROLES).includes(req.body.role) ? req.body.role : 'paciente';
    await inDemo(async () => {
      const u = (await q('select id from users where email=$1', [ROLES[role]])).rows[0];
      if (!u) throw new Error('Usuário de demonstração ausente');
      res.cookie('vm', 'demo', { httpOnly: true, secure: PROD, sameSite: 'lax', maxAge: 864e5, path: '/' });
      await startSession(res, req, u.id);
    });
    res.json({ ok: true });
  }));

  return { reset, isDemoReq: req => cookie(req, 'vm') === 'demo' };
};

// ------------------------------------------------------------------ dados fictícios
async function seed(q) {
  const T = new Date(Date.now() - 3 * 3600e3); // Brasília
  const iso = d => new Date(T.getTime() - d * 864e5).toISOString().slice(0, 10);
  const at = (d, h, m = 0) => { const x = new Date(iso(d) + 'T00:00:00-03:00'); x.setHours(x.getHours() + h, m); return x.toISOString(); };
  const hash = await bcrypt.hash(crypto.randomBytes(18).toString('hex'), 8); // ninguém entra por senha na demo
  const user = async (email, name, role, reg, title) => (await q('insert into users(email,pass_hash,name,role,reg,title,consent_at,consent_version) values($1,$2,$3,$4,$5,$6,$7,$8) returning id', [email, hash, name, role, reg, title, role === 'paciente' ? new Date() : null, role === 'paciente' ? '2026-12-v1' : null])).rows[0].id;
  const MD = await user(ROLES.medico, 'Dra. Ana Lima', 'medico', 'CRM 000000/SP', 'Diretora clínica');
  const NT = await user(ROLES.nutri, 'Bruno Costa', 'nutri', 'CRN 00000/SP', 'Nutricionista esportivo');
  const PT = await user(ROLES.personal, 'Carla Reis', 'personal', 'CREF 000000-G/SP', 'Personal trainer');
  const AD = await user(ROLES.admin, 'Gestão Vitalis', 'admin', null, 'Gestão');
  const AL = await user(ROLES.paciente, 'Mari', 'paciente');
  const AL2 = await user('ro@demo.vitalis', 'Ro', 'paciente');
  const AL3 = await user('jp@demo.vitalis', 'João', 'paciente');

  const pat = async (code, ini, sex, age, goal, start, restr, uid, height) => (await q('insert into patients(code,initials,sex,age,goal,start_date,restrictions,user_id,created_by,height_cm,plan) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id', [code, ini, sex, age, goal, iso(start), restr, uid, AD, height, { phase: start <= 30 ? 'Fase 1 · Adaptação metabólica' : 'Fase 2 · Aceleração', waterGlasses: 10, glassMl: 280, sleepTarget: 7.5, habits: [{ id: 'sono', title: 'Dormir até 23h', detail: 'Meta de 7h30 de sono' }, { id: 'passos', title: '8.000 passos', detail: 'Caminhe depois do almoço' }] }])).rows[0].id;
  const P1 = await pat('VF-001', 'M.S.', 'F', 38, 'Emagrecimento', 41, 'Hipotireoidismo controlado. Joelho direito: evitar impacto.', AL, 165);
  const P2 = await pat('VF-002', 'R.A.', 'M', 52, 'Saúde metabólica', 23, 'DM2 recém-diagnosticado.', AL2, 178);
  const P3 = await pat('VF-003', 'J.P.', 'M', 45, 'Performance', 12, null, AL3, 181);
  const P4 = await pat('VF-004', 'L.C.', 'F', 33, 'Recomposição corporal', 0, null, null, 160);
  await q("update patients set invite_code='DEMO1234' where id=$1", [P4]);

  const day = (pid, d, data, red = false) => q('insert into days(patient_id,date,data,red) values($1,$2,$3,$4) on conflict do nothing', [pid, iso(d), data, red]);
  const meals = ['cafe', 'almoco', 'lanche', 'jantar'];
  for (let d = 40; d >= 1; d--) {
    if (d % 9 === 4) continue;
    const m = {}; meals.forEach((k, i) => { if ((d + i) % 6 !== 0) m[k] = { done: true, choice: {}, fome: 3, sac: 4 }; });
    await day(P1, d, { energia: d < 15 ? 4 : 3, humor: 4, sonoQ: 3 + (d % 2), fome: 2, agua: 7 + (d % 3), sono: 6.5 + (d % 3) / 2, peso: +(84.6 - (40 - d) * 0.105 + (d % 3) * 0.15).toFixed(1), dieta: d % 7 === 0 ? 'parcial' : 'plano', treino: d % 2 ? 'feito' : 'descanso', treinoNome: d % 2 ? (d % 4 === 1 ? 'Treino A' : 'Treino B') : undefined, min: d % 2 ? 50 : 0, pse: d % 2 ? 7 : undefined, passos: 6000 + (40 - d) * 120, sint: d === 20 ? ['cabeca'] : [], meals: m, tasks: { sono: d % 3 !== 0, passos: d % 2 === 0 }, checkin: 'ok' });
  }
  for (let d = 22; d >= 4; d--) { if (d % 4 === 0) continue; await day(P2, d, { energia: 3, humor: 3, sonoQ: 3, agua: 6, sono: 5.5, glicemia: 128 - (22 - d), pas: 142 - Math.round((22 - d) / 2), pad: 92, peso: +(97.2 - (22 - d) * 0.08).toFixed(1), dieta: d % 3 ? 'plano' : 'fora', treino: d % 2 ? 'feito' : 'nao', sint: [] }); }
  for (let d = 11; d >= 0; d--) await day(P3, d, { energia: 4, humor: 4, sonoQ: 4, agua: 9, sono: 7.5, min: 60, pse: 8, passos: 11000, peso: +(78.4 - (11 - d) * 0.05).toFixed(1), dieta: 'plano', treino: 'feito', treinoNome: 'Força', sint: d === 1 ? ['palpit'] : [], checkin: d === 1 ? 'red' : 'ok' }, d === 1);

  const entry = (pid, type, d, role, uid, text, vals = {}) => q('insert into entries(patient_id,type,date,role,author_id,text,vals) values($1,$2,$3,$4,$5,$6,$7)', [pid, type, iso(d), role, uid, text, vals]);
  await entry(P1, 'exam', 40, 'medico', MD, null, { glicemia: 102, hba1c: 5.9, insulina: 14.2, tg: 168, hdl: 42, ldl: 138, vitd: 21, tsh: 2.8, hb: 13.1, tfge: 98 });
  await entry(P1, 'exam', 19, 'medico', MD, null, { glicemia: 94, hba1c: 5.7, insulina: 10.8, tg: 131, hdl: 45, vitd: 29 });
  await entry(P1, 'note', 40, 'medico', MD, 'Consulta inicial. Resistência insulínica leve (HbA1c 5,9), dislipidemia e vitamina D baixa. Iniciada reposição de vitamina D. Liberada para treino de força com cuidado no joelho direito.');
  await entry(P1, 'measure', 40, 'nutri', NT, null, { peso: 84.6, gordura: 31.0, massaMagra: 52.1, cintura: 94, quadril: 112 });
  await entry(P1, 'measure', 29, 'nutri', NT, null, { peso: 82.2, gordura: 29.4, massaMagra: 52.4, cintura: 91, quadril: 110 });
  await entry(P1, 'measure', 10, 'nutri', NT, null, { peso: 80.6, gordura: 27.5, massaMagra: 52.6, cintura: 88, quadril: 107 });
  await entry(P1, 'note', 10, 'nutri', NT, 'Boa adesão (6 de 7 dias). Troquei o lanche da tarde para aumentar proteína. Meta de água: 2,8 L.');
  await entry(P1, 'note', 2, 'personal', PT, 'Agachamento subiu para 40 kg (4×10) sem dor no joelho. Manter afundo fora até reavaliação.');
  await entry(P2, 'exam', 22, 'medico', MD, null, { glicemia: 131, hba1c: 6.8, tg: 260, ldl: 152, tfge: 72 });
  await entry(P2, 'note', 22, 'medico', MD, 'DM2 recém-diagnosticado. Iniciada metformina. Monitorar glicemia de jejum e pressão pelo app.');
  await entry(P3, 'measure', 12, 'nutri', NT, null, { peso: 78.4, gordura: 17.5, cintura: 84 });

  const X = (name, group, sets, reps, load, rest, extra = {}) => ({ name, group, sets, reps, load, rest, notes: '', cadence: extra.cadence || '', adapt: extra.adapt || '', media: '' });
  const wk = (pid, name, focus, ex, days, note, pos) => q('insert into workouts(patient_id,name,focus,exercises,position,updated_by,days,note,progression,published_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,now())', [pid, name, focus, JSON.stringify(ex), pos, PT, JSON.stringify(days), note, 'Dupla progressão: 8 → 12 reps, depois +2,5 kg']);
  await wk(P1, 'Treino A', 'Inferiores', [X('Agachamento livre', 'Inferiores', 4, '10', '40 kg', 90, { cadence: '3-0-1', adapt: 'Amplitude até 90° por causa do joelho direito. Se a dor passar de 3 em 10, pare e avise pelo chat.' }), X('Leg press 45°', 'Inferiores', 3, '12', '120 kg', 90, { adapt: 'Pés mais altos na plataforma para poupar o joelho.' }), X('Stiff com halteres', 'Inferiores', 3, '10', '2×14 kg', 75), X('Step-up no banco', 'Inferiores', 3, '10 cada', '2×6 kg', 60, { adapt: 'Substitui o afundo enquanto o joelho estiver sensível.' }), X('Cadeira flexora', 'Inferiores', 3, '12', '35 kg', 60), X('Panturrilha em pé', 'Inferiores', 4, '15', '50 kg', 45)], [1, 4], 'Prioridade é preservar massa magra enquanto perde gordura. Se sentir dor no joelho, troque por step-up e me avise.', 1);
  await wk(P1, 'Treino B', 'Superiores e core', [X('Supino com halteres', 'Superiores', 4, '10', '2×12 kg', 90), X('Remada curvada', 'Superiores', 4, '10', '30 kg', 75), X('Desenvolvimento com halteres', 'Superiores', 3, '10', '2×8 kg', 75), X('Puxada na polia', 'Superiores', 3, '12', '35 kg', 60), X('Prancha', 'Core', 3, '40 s', '', 45), X('Ponte de glúteo', 'Core', 3, '12', '20 kg', 60)], [2, 5], 'Foque na execução controlada. Sobe 2,5 kg quando fizer 12 reps em todas as séries.', 2);
  // Sessões com séries e cargas progredindo (alimenta progressão de cargas, ACWR e gasto do treino).
  for (let d = 39, n = 0; d >= 1; d -= 2, n++) {
    const A = d % 4 === 1, k = Math.floor(n / 3) * 2.5, sets = [];
    const add = (ex, load, reps, c) => { for (let i = 1; i <= c; i++) sets.push({ ex, set: i, reps: reps - (i > 2 ? 1 : 0), load, done: true }); };
    if (A) { add('Agachamento livre', 32.5 + k, 10, 4); add('Leg press 45°', 100 + k * 2, 12, 3); add('Cadeira flexora', 30 + k / 2, 12, 3); }
    else { add('Supino com halteres', 20 + k / 2, 10, 4); add('Remada curvada', 25 + k / 2, 10, 4); add('Puxada na polia', 30 + k / 2, 12, 3); }
    await q('insert into sessions_log(patient_id,date,name,sets,pse,minutes) values($1,$2,$3,$4,$5,$6)', [P1, iso(d), A ? 'Treino A' : 'Treino B', JSON.stringify(sets), d < 8 ? 8 : 7, d < 8 ? 60 : 50]);
  }
  await wk(P3, 'Força', 'Corpo inteiro', [X('Agachamento livre', 'Inferiores', 5, '5', '100 kg', 150), X('Supino com halteres', 'Superiores', 5, '5', '2×30 kg', 120), X('Remada curvada', 'Superiores', 4, '8', '70 kg', 90)], [1, 3, 5], 'HIIT suspenso até avaliação médica da palpitação.', 1);

  const group = (name, options) => ({ name, options: options.map(([label, kcal, prot]) => ({ label, kcal, prot })) });
  const PROT = group('Proteína', [['Frango grelhado · 150 g', 240, 45], ['Patinho moído · 130 g', 250, 41], ['Tilápia grelhada · 180 g', 230, 47], ['Ovos · 3 inteiros + 2 claras', 250, 26]]);
  const CARB = group('Carboidrato', [['Arroz integral · 4 col. (100 g)', 125, 3], ['Batata-doce · 150 g', 130, 2], ['Macarrão integral cozido · 100 g', 125, 5], ['Mandioca cozida · 100 g', 125, 1]]);
  const LEG = group('Leguminosa', [['Feijão · 1 concha (80 g)', 75, 5], ['Lentilha · 1 concha (80 g)', 90, 7], ['Grão-de-bico · 3 col. (60 g)', 100, 5]]);
  const GORD = group('Gordura boa', [['Azeite extravirgem · 1 col. chá', 45, 0], ['Abacate · 2 col. sopa', 50, 1], ['Castanhas · 3 unidades', 55, 1]]);
  const FRUTA = group('Fruta', [['Mamão · 1 xícara', 55, 1], ['Banana · 1 unidade', 90, 1], ['Morango · 10 unidades', 35, 1], ['Maçã · 1 unidade', 70, 0]]);
  // Itens do plano calculados pela base de alimentos (a mesma do montador da nutricionista).
  const VF = {}; new Function('window', fs.readFileSync(path.join(__dirname, 'public', 'foods.js'), 'utf8'))(VF);
  const FD = Object.fromEntries(VF.VFOODS.map(r => [r[0], r]));
  const r1 = v => Math.round(v * 10) / 10;
  const F = list => list.map(([id, g]) => { const [, name, , kcal, prot, carb, gord, fib, med, medG] = FD[id]; return { fid: id, food: name, g, qty: `${g} g (${r1(g / medG)} ${med})`, kcal: r1(kcal * g / 100), prot: r1(prot * g / 100), carb: r1(carb * g / 100), gord: r1(gord * g / 100), fib: r1(fib * g / 100) }; });
  const plan = {
    calc: { peso: 80.6, altura: 165, idade: 38, sexo: 'F', fator: 1.55, deficit: 18, protKg: 1.7, gordKg: 0.7, tmb: 1515, get: 2348, kcal: 1650, prot: 137, carb: 150, gord: 56 },
    kcal: 1650, prot: 130, carb: 150, gord: 52,
    meals: [
      { id: 'cafe', time: '07:30', name: 'Café da manhã', items: F([['f043', 165], ['f007', 25], ['f072', 150], ['f122', 50]]), groups: [FRUTA], free: 'Café e chás sem açúcar à vontade.' },
      { id: 'almoco', time: '12:30', name: 'Almoço', items: F([['f030', 150], ['f002', 100], ['f020', 86], ['f101', 50], ['f110', 4]]), groups: [PROT, CARB, LEG, GORD], free: 'Salada de folhas e legumes crus ou cozidos: à vontade.' },
      { id: 'lanche', time: '16:00', name: 'Lanche pré-treino', items: F([['f052', 170], ['f061', 15], ['f070', 70], ['f005', 15]]), groups: [FRUTA], free: '' },
      { id: 'jantar', time: '20:00', name: 'Jantar', items: F([['f036', 150], ['f100', 150], ['f011', 150]]), groups: [PROT, CARB, GORD], free: 'Legumes à vontade.' }
    ],
    notes: 'Beba água ao longo do dia (10 copos de 280 ml). Prefira temperos naturais. Em restaurante, monte o prato como no almoço.'
  };
  await q('insert into meal_plans(patient_id,version,data,author_id,sent_at) values($1,2,$2,$3,now())', [P1, plan, NT]);
  await q("insert into meal_reviews(patient_id,date,meal_id,rating,comment,author_id) values($1,$2,'almoco','plano','Prato perfeito! Boa troca do arroz pela batata-doce.',$3)", [P1, iso(1), NT]);

  const appt = (pid, role, pro, kind, when, modality, status, extra = {}) => q('insert into appointments(patient_id,role,professional_id,kind,starts_at,modality,status,video_url,pre,summary) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [pid, role, pro, kind, when, modality, status, modality === 'video' ? 'https://meet.jit.si/vitalis-demo-' + crypto.randomBytes(6).toString('hex') : null, extra.pre || {}, extra.summary || {}]);
  await appt(P1, 'medico', MD, 'Retorno metabólico', at(-3, 10), 'video', 'confirmada');
  await appt(P1, 'nutri', NT, 'Retorno de nutrição', at(-1, 14), 'video', 'confirmada');
  await appt(P1, 'personal', PT, 'Reavaliação física', null, 'presencial', 'solicitada', { pre: { pref: 'Prefiro de manhã' } });
  await appt(P2, 'medico', MD, 'Retorno: ajuste de metformina', at(0, 15, 30), 'video', 'confirmada', { pre: { goal: 'Entender se posso parar o remédio', medChange: false, newSymptom: 'Um pouco de enjoo depois do almoço', consentAt: new Date().toISOString(), answeredAt: new Date().toISOString() } });
  await appt(P3, 'medico', MD, 'Avaliação da palpitação', at(0, 17), 'presencial', 'confirmada');
  const encId = (await q('insert into encounters(patient_id,author_id,role,date,data,finished_at) values($1,$2,$3,$4,$5,now()) returning id', [P1, MD, 'medico', iso(40), { kind: 'Consulta inicial', s: 'Cansaço à tarde e dificuldade para perder peso.', o: 'Peso 84,6 kg; PA 124/80; cintura 94 cm.', a: 'Resistência insulínica leve; vitamina D baixa.', p: 'Mudança de estilo de vida no VitaFlow 90D; reposição de vitamina D; exames de controle no dia 21.', cid: ['R73.9 · Hiperglicemia não especificada', 'E55.9 · Deficiência de vitamina D'], rx: [{ name: 'Colecalciferol 7.000 UI', dose: '1 cápsula por semana · 60 dias' }], exams: [], referrals: [], orient: ['Tomar a vitamina D com o almoço.', 'Fazer o check-in todos os dias.'], minutes: 40 }])).rows[0].id;
  await q("insert into appointments(patient_id,role,professional_id,kind,starts_at,modality,status,summary) values($1,'medico',$2,'Consulta inicial',$3,'video','realizada',$4)", [P1, MD, at(40, 10), { orient: ['Tomar a vitamina D com o almoço.', 'Fazer o check-in todos os dias.'], rx: [{ name: 'Colecalciferol 7.000 UI', dose: '1 cápsula por semana · 60 dias' }], exams: [], minutes: 40, encounterId: encId }]);
  await q('insert into medications(patient_id,name,dose,schedule,author_id) values($1,$2,$3,$4,$5)', [P1, 'Colecalciferol 7.000 UI', '1 cápsula por semana', 'Com o almoço', MD]);
  await q('insert into medications(patient_id,name,dose,schedule,author_id) values($1,$2,$3,$4,$5)', [P2, 'Metformina 500 mg', '1 comprimido', 'No jantar', MD]);
  await q('insert into exam_requests(patient_id,items,due,prep,author_id) values($1,$2,$3,$4,$5)', [P1, JSON.stringify(['Glicemia de jejum', 'Hemoglobina glicada', 'Insulina de jejum', 'Perfil lipídico', 'TGO / TGP', 'Vitamina D']), iso(-44), 'Jejum de 8 a 12 h; evite álcool e treino intenso na véspera.', MD]);

  const msg = (pid, uid, role, text, fromP, d, h) => q('insert into messages(patient_id,author_id,role,text,from_patient,created_at) values($1,$2,$3,$4,$5,$6)', [pid, uid, role, text, fromP, at(d, h)]);
  await msg(P1, PT, 'personal', 'Subi a carga do agachamento para 40 kg. Capricha na descida controlada!', false, 1, 8);
  await msg(P1, NT, 'nutri', 'Mari, ótima semana! Lembra de bater a meta de água amanhã.', false, 1, 18);
  await msg(P1, AL, 'paciente', 'Obrigada! Posso trocar o arroz por batata-doce no almoço?', true, 0, 9);
  await msg(P3, AL3, 'paciente', 'Ontem senti o coração acelerado no fim do treino, passou depois de uns 10 min.', true, 1, 21);

  const task = (pid, title, role, due, uid) => q('insert into tasks(patient_id,title,role,due,author_id) values($1,$2,$3,$4,$5)', [pid, title, role, due == null ? null : iso(due), uid]);
  await task(P1, 'Revisar exames de controle e definir conduta', 'medico', -3, MD);
  await task(P3, 'Avaliar palpitação: ECG e consulta', 'medico', 0, PT);
  await task(P2, 'Plano com menor carga glicêmica no jantar', 'nutri', -2, MD);
  await task(P4, 'Bioimpedância inicial', 'nutri', -3, AD);
  await task(P1, 'Agendar reavaliação física (pedido da aluna)', 'personal', 1, AL);
  await task(P4, 'Avaliação física e montar Treino A/B', 'personal', -4, AD);
  await q("insert into flags(patient_id,text,sev,role,author_id) values($1,'Relatou palpitação no fim do treino intenso. HIIT suspenso até avaliação médica.','high','personal',$2)", [P3, PT]);

  // Fichas estruturadas (anamnese, antropometria, gasto energético, avaliação física, periodização, plano terapêutico).
  const rec = (pid, kind, day, role, author, data) => q('insert into records(patient_id,kind,date,role,author_id,data) values($1,$2,$3,$4,$5,$6)', [pid, kind, iso(day), role, author, data]);
  await rec(P1, 'anamnese_med', 40, 'medico', MD, { label: 'Anamnese médica e esportiva', queixa: 'Ganho de peso progressivo nos últimos 3 anos e cansaço à tarde.', hda: 'Ganhou 12 kg desde a segunda gestação. Tentou dietas restritivas com efeito sanfona. Hipotireoidismo diagnosticado há 5 anos, em uso de levotiroxina.', objetivo: 'Emagrecimento', ap: ['Hipotireoidismo', 'Dislipidemia'], af: ['Diabetes', 'Hipertensão'], meds: 'Levotiroxina 75 mcg em jejum', alergias: 'Nega', tabaco: 'Nunca fumou', alcool: 3, sono_h: 6, sono_q: 'Regular', estresse: 7, sentado: 9, modalidade: 'Caminhada eventual', nivel: 'Iniciante (< 6 meses)', freq: 1, min_sem: 60, lesoes: 'Condromalácia patelar no joelho direito (2022).', dor: 2, dor_local: 'Joelho direito ao descer escadas', parq1: 'nao', parq2: 'nao', parq3: 'nao', parq4: 'sim', parq5: 'sim', parq6: 'sim', parq7: 'nao', rs: ['Cansaço fora do comum', 'Intestino preso', 'Dor articular'], peso: 84.2, altura: 165, cintura: 98, quadril: 112, pas: 128, pad: 82, fc: 78, spo2: 98, ef: 'Tireoide sem nódulos palpáveis. Crepitação patelar à direita, sem derrame.', hd: 'E66.0 Obesidade grau I\nE03.9 Hipotireoidismo (controlado)\nE78.5 Dislipidemia', conduta: 'Programa VitaFlow 90D. Solicitar perfil metabólico, tireoide e vitamina D. Fortalecimento de quadríceps sem impacto.', liberacao: 'restricoes', restr: 'Sem impacto e sem flexão de joelho além de 90° no joelho direito', fcmax: 165, retorno: iso(-20) });
  await rec(P1, 'antropometria', 40, 'nutri', NT, { label: 'Avaliação antropométrica', protocolo: 'pollock3', peso: 84.2, altura: 165, tr: 32, si: 34, cx: 41, cintura: 98, quadril: 112, braco: 34, coxa: 64, obs: 'Avaliação inicial.' });
  await rec(P1, 'antropometria', 12, 'nutri', NT, { label: 'Avaliação antropométrica', protocolo: 'pollock3', peso: 80.9, altura: 165, tr: 29, si: 30, cx: 38, cintura: 93, quadril: 109, braco: 33, coxa: 62, obs: 'Boa resposta: redução de 5 cm de cintura.' });
  await rec(P1, 'gasto_energetico', 39, 'nutri', NT, { label: 'Gasto energético', peso: 84.2, altura: 165, idade: 38, sexo: 'F', mm: 55, eq: 'mifflin', fa: '1.375', ex: 180, ajuste: -500, protkg: 1.7, gordkg: 0.7, obs: 'Déficit moderado; proteína alta pelo uso de treino de força.' });
  await rec(P1, 'anamnese_nutri', 39, 'nutri', NT, { label: 'Anamnese nutricional', acorda: '06:30', dorme: '23:30', trabalho: 'Analista, home office 3x/semana', treino_h: '18:30', fora: 4, cozinha: 'Ela mesma', padrao: 'Onívoro', refeicoes: 4, agua: 1.2, alcool: 'Vinho no fim de semana', prefere: 'Frango, ovos, frutas vermelhas, café', aversao: 'Fígado, quiabo', intol: ['Lactose'], bristol: '2', evac: 3, gi: ['Constipação', 'Distensão'], comp: ['Come com telas', 'Fome noturna', 'Vontade de doce'], fome: 7, dietas: 'Low carb (2023): perdeu 6 kg e recuperou em 4 meses.', peso_max: 86, peso_min: 62, supl: 'Nenhum', r24: [{ hora: '07:00', ref: 'Café', alim: 'Pão francês com manteiga, café com açúcar' }, { hora: '12:30', ref: 'Almoço', alim: 'Arroz, feijão, bife, salada pequena' }, { hora: '16:00', ref: 'Lanche', alim: 'Biscoito recheado' }, { hora: '21:30', ref: 'Jantar', alim: 'Pizza 3 fatias' }], dx: 'Excesso de peso com padrão alimentar de alta densidade energética à noite, baixa ingestão de fibras e água. Meta: -0,5 a -0,8 kg/semana preservando massa magra.' });
  await rec(P1, 'suplementacao', 30, 'nutri', NT, { label: 'Suplementação', itens: [{ nome: 'Creatina monohidratada', dose: '3 g', hora: 'Qualquer horário', obj: 'Preservar massa magra e força' }, { nome: 'Whey protein isolado', dose: '30 g', hora: 'Pós-treino', obj: 'Atingir meta proteica' }, { nome: 'Psyllium', dose: '5 g', hora: 'Com água, no almoço', obj: 'Intestino' }], obs: 'Levotiroxina sempre em jejum, 30 min antes de qualquer suplemento.' });
  await rec(P1, 'avaliacao_fisica', 38, 'personal', PT, { label: 'Avaliação física', peso: 84, fc: 78, pas: 126, pad: 80, cooper: 1650, flexao: 4, abd: 18, sentar: 22, prancha: 35, agach: 22, rm: [{ ex: 'Leg press 45°', carga: 100, reps: 12 }, { ex: 'Supino com halteres', carga: 20, reps: 10 }, { ex: 'Remada curvada', carga: 25, reps: 10 }], mob_ombro: 'Adequada', mob_quadril: 'Limitada', mob_tornozelo: 'Limitada', mob_coluna: 'Adequada', postura: 'Joelho direito em valgo dinâmico no agachamento.' });
  await rec(P1, 'avaliacao_fisica', 8, 'personal', PT, { label: 'Avaliação física', peso: 80.6, fc: 70, pas: 120, pad: 78, cooper: 1890, flexao: 9, abd: 26, sentar: 25, prancha: 60, agach: 30, rm: [{ ex: 'Leg press 45°', carga: 120, reps: 12 }, { ex: 'Supino com halteres', carga: 24, reps: 10 }, { ex: 'Remada curvada', carga: 30, reps: 10 }], mob_ombro: 'Adequada', mob_quadril: 'Adequada', mob_tornozelo: 'Limitada', mob_coluna: 'Adequada', postura: 'Valgo dinâmico reduzido após fortalecimento de glúteo médio.' });
  await rec(P1, 'periodizacao', 40, 'personal', PT, { label: 'Periodização', inicio: iso(41), modelo: 'Linear', objetivo: 'Perder gordura preservando massa magra; fortalecer joelho', mesos: [{ nome: 'Base', fase: 'Adaptação anatômica', sem: 3, int: 'RPE 6–7', vol: 'Moderado', foco: 'Técnica e estabilidade de joelho' }, { nome: 'Hipertrofia 1', fase: 'Hipertrofia', sem: 4, int: '65–75% 1RM', vol: 'Alto', foco: 'Volume em inferiores' }, { nome: 'Deload', fase: 'Deload', sem: 1, int: 'RPE 5', vol: 'Baixo', foco: 'Recuperação' }, { nome: 'Força', fase: 'Força', sem: 3, int: '75–85% 1RM', vol: 'Moderado', foco: 'Cargas altas, poucas reps' }, { nome: 'Fechamento', fase: 'Condicionamento', sem: 2, int: 'RPE 7–8', vol: 'Moderado', foco: 'Circuitos e reavaliação' }], obs: 'Progressão dupla. Sobe carga quando completa 12 reps em todas as séries com RPE ≤ 8.' });
  await rec(P1, 'plano_terapeutico', 39, 'medico', MD, { label: 'Plano terapêutico', resumo: 'Obesidade grau I com dislipidemia e hipotireoidismo controlado. Foco: perder 8 kg de gordura em 90 dias, melhorar TG e condicionamento, sem dor no joelho.', reav: iso(-49), metas: [{ area: 'nutri', ind: 'peso', alvo: 76, prazo: iso(-49), desc: '−0,5 a −0,8 kg por semana' }, { area: 'medico', ind: 'cintura', alvo: 88, prazo: iso(-49), desc: 'Sair da faixa de risco de síndrome metabólica' }, { area: 'medico', ind: 'tg', alvo: 150, prazo: iso(-30), desc: 'Normalizar triglicerídeos' }, { area: 'personal', ind: 'vo2', alvo: 32, prazo: iso(-49), desc: 'Cooper acima de 1.930 m' }, { area: 'nutri', ind: 'gordura', alvo: 30, prazo: iso(-49), desc: 'Pollock 3 dobras' }, { area: 'personal', ind: 'adesao', alvo: 12, prazo: iso(-49), desc: 'Check-in em 12 de cada 14 dias' }], i_med: 'Manter levotiroxina. Repetir perfil lipídico e TSH no dia 45.', i_nut: 'Déficit de 500 kcal, proteína 1,7 g/kg, jantar estruturado para reduzir fome noturna.', i_per: 'Força 2x/semana + caminhada inclinada. Sem impacto no joelho direito.', i_pac: 'Registrar o dia no app, dormir até 23h, 8.000 passos.' });
  await rec(P2, 'anamnese_med', 22, 'medico', MD, { label: 'Anamnese médica e esportiva', queixa: 'DM2 recém-diagnosticado em exame de rotina.', objetivo: 'Controle metabólico', ap: ['Diabetes tipo 2', 'Hipertensão'], af: ['Infarto/AVC antes dos 55 (H) ou 65 (M)', 'Diabetes'], meds: 'Metformina 850 mg 2x/dia; Losartana 50 mg', tabaco: 'Ex-tabagista', nivel: 'Sedentário', parq1: 'sim', parq4: 'sim', parq5: 'sim', peso: 96, altura: 178, cintura: 108, pas: 138, pad: 88, fc: 82, hd: 'E11.9 Diabetes tipo 2\nI10 Hipertensão', conduta: 'Teste ergométrico antes de intensidade alta. Iniciar caminhada e força leve.', liberacao: 'exames', restr: 'Somente intensidade leve a moderada até o teste ergométrico', fcmax: 130 });
}
