// Teste de ponta a ponta da API. Uso: BASE=http://localhost:3000 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm test
const BASE = process.env.BASE || 'http://localhost:3000';
let n = 0;
const assert = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exit(1); } n++; console.log('ok -', m); };
function client() {
  let ck = '';
  return async (method, url, body) => {
    const r = await fetch(BASE + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie: ck }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
    let j = null; try { j = await r.json(); } catch (e) {}
    return { s: r.status, j };
  };
}
const iso = d => { const t = new Date(Date.now() - 3 * 3600e3 - d * 864e5); return t.toISOString().slice(0, 10); };
(async () => {
  const adm = client(), pac = client(), med = client(), anon = client();
  let r = await adm('POST', '/api/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  assert(r.s === 200, 'gestão faz login');
  r = await adm('GET', '/api/me'); assert(r.j.role === 'admin', 'perfil gestão');
  if (r.j.mustChange) { r = await adm('POST', '/api/password', { current: process.env.ADMIN_PASSWORD, next: process.env.ADMIN_PASSWORD }); assert(r.s === 200, 'troca de senha do 1º acesso'); }
  r = await anon('POST', '/api/login', { email: 'x@y.z', password: 'errada' }); assert(r.s === 401, 'senha errada recusada');
  r = await anon('GET', '/api/patients'); assert(r.s === 401, 'sem login não lista pacientes');
  r = await adm('GET', '/api/patients/nao-existe'); assert(r.s === 404, 'id inválido vira 404, sem erro interno');
  const em = 'medico' + Date.now() + '@teste.local';
  r = await adm('POST', '/api/staff', { name: 'Dr. Teste', email: em, role: 'medico' }); assert(r.j.tempPassword, 'gestão cria médico com senha provisória');
  r = await med('POST', '/api/login', { email: em.toUpperCase(), password: r.j.tempPassword }); assert(r.s === 200, 'médico entra (e-mail sem diferenciar maiúsculas)');
  r = await med('GET', '/api/staff'); assert(r.s === 403, 'médico não acessa gestão de equipe');
  const code = 'VF-T' + String(Date.now()).slice(-6);
  r = await adm('POST', '/api/patients', { code, initials: 'AB', sex: 'F', age: 40, goal: 'Emagrecimento', startDate: iso(18), restrictions: 'CPF 123.456.789-00' });
  assert(r.s === 400, 'bloqueia CPF nas observações');
  r = await adm('POST', '/api/patients', { code, initials: 'AB', sex: 'F', age: 40, goal: 'Emagrecimento', startDate: iso(18), restrictions: 'Hipotireoidismo' });
  assert(r.j.invite_code, 'cadastra paciente e gera convite'); const pid = r.j.id, inv = r.j.invite_code;
  r = await pac('POST', '/api/signup', { invite: inv, name: 'Paciente', email: 'p' + Date.now() + '@teste.local', password: 'curta' }); assert(r.s === 400, 'exige consentimento e senha forte');
  r = await pac('POST', '/api/signup', { invite: inv, name: 'Paciente', email: 'p' + Date.now() + '@teste.local', password: 'senha-paciente-1', consent: true }); assert(r.s === 200, 'paciente cria conta pelo convite');
  r = await anon('GET', '/api/invite/' + inv); assert(r.s === 404, 'convite não pode ser reutilizado');
  r = await pac('GET', '/api/patients'); assert(r.s === 403, 'paciente não vê lista da equipe');
  r = await pac('GET', '/api/patients/' + pid); assert(r.s === 403, 'paciente não abre ficha da equipe');
  r = await med('POST', `/api/patients/${pid}/workouts`, { name: 'Treino A', focus: 'Inferiores', exercises: [{ name: 'Agachamento', sets: 4, reps: '10', rest: 60 }] }); assert(r.s === 200, 'treino criado');
  r = await med('POST', `/api/patients/${pid}/entries`, { type: 'exam', date: iso(5), vals: { glicemia: 112, hba1c: 6.0, ldl: 195 } }); assert(r.s === 200, 'exames lançados');
  r = await med('POST', `/api/patients/${pid}/entries`, { type: 'note', date: iso(5), text: 'Evolução interna' }); assert(r.s === 200, 'evolução clínica lançada');
  r = await med('POST', `/api/patients/${pid}/entries`, { type: 'measure', date: iso(18), vals: { peso: 90 } }); assert(r.s === 200, 'medida inicial');
  r = await pac('PUT', '/api/my/days/' + iso(3), { energia: 4, sono: 7, dieta: 'plano', agua: 6, peso: 86, treino: 'feito', sint: ['cansaco'] }); assert(r.s === 200 && !r.j.red, 'diário salvo');
  r = await pac('PUT', '/api/my/days/2099-01-01', { energia: 3 }); assert(r.s === 400, 'não aceita data futura');
  r = await pac('POST', '/api/my/messages', { text: 'Dúvida sobre o treino' }); assert(r.s === 200, 'paciente envia mensagem');
  r = await med('GET', '/api/patients'); assert(r.j.find(p => p.id === pid).unread === 1, 'equipe vê mensagem não lida');
  r = await med('POST', `/api/patients/${pid}/messages`, { text: 'Bom trabalho!' }); assert(r.s === 200, 'médico responde');
  r = await pac('GET', '/api/my'); assert(r.j.workouts.length === 1 && r.j.days.length >= 1 && r.j.messages.length === 2, 'paciente vê treino, diário e mensagens');
  assert(!JSON.stringify(r.j).includes('Evolução interna'), 'paciente não vê evoluções clínicas internas');
  r = await med('GET', '/api/patients'); const row = r.j.find(p => p.id === pid);
  assert(row.alerts.some(a => a.text.includes('LDL')) && row.alerts.some(a => a.text.includes('HbA1c')), 'alertas de exames no painel');
  assert(row.alerts.some(a => a.text.includes('Perda de peso')), 'alerta de perda de peso rápida');
  r = await pac('PUT', '/api/my/days/' + iso(1), { energia: 2, sint: ['peito'] }); assert(r.j.red === true, 'sinal de alarme detectado');
  r = await med('GET', '/api/patients'); assert(r.j.find(p => p.id === pid).alerts[0].sev === 'crit', 'alarme do diário vira alerta crítico no topo');
  r = await med('POST', '/api/patients/' + pid + '/tasks', { title: 'Revisar LDL', role: 'medico', due: iso(-2) }); assert(r.s === 200, 'tarefa criada');
  r = await med('GET', '/api/tasks'); assert(r.j.some(t => t.title === 'Revisar LDL'), 'tarefa aparece para o médico');
  r = await pac('GET', '/api/my/export'); assert(r.j && r.j.days && r.j.account, 'paciente exporta seus dados (LGPD)');
  r = await med('GET', '/api/patients/' + pid); r = await adm('GET', '/api/audit'); assert(r.j.some(a => a.action === 'patient_view'), 'abertura de ficha registrada no log');
  const csrf = await fetch(BASE + '/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=1' }); assert(csrf.status === 415, 'bloqueia formulário de outro site (CSRF)');
  r = await pac('POST', '/api/logout', {}); r = await pac('GET', '/api/my'); assert(r.s === 401, 'logout encerra a sessão');
  console.log(`\nTODOS OS ${n} TESTES PASSARAM`);
})().catch(e => { console.error(e); process.exit(1); });
