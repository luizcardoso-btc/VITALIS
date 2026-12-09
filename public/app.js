// Vitalis · app (paciente em modo esporte + painel da equipe)
(() => {
'use strict';
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoOf(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); };
const diff = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
const fmtD = iso => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '');
const fmtDT = ts => { const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const nf = (v, d = 1) => (v == null ? '–' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d }));

const ROLE = { admin: 'Gestão', medico: 'Médico', nutri: 'Nutricionista', personal: 'Personal', paciente: 'Paciente' };
const SEVL = { crit: 'Crítico', high: 'Alto', mod: 'Moderado' };
const SINT = [['cansaco', 'Cansaço'], ['cabeca', 'Dor de cabeça'], ['ansiedade', 'Ansiedade'], ['insonia', 'Insônia'], ['dores', 'Dor muscular'], ['intestino', 'Intestino irregular'], ['fome', 'Fome fora de hora'], ['peito', 'Dor no peito', 1], ['ar', 'Falta de ar', 1], ['desmaio', 'Desmaio ou tontura forte', 1], ['abdome', 'Dor abdominal forte', 1], ['palpit', 'Palpitação', 1]];
const SINTL = Object.fromEntries(SINT.map(s => [s[0], s[1]]));
const REDS = SINT.filter(s => s[2]).map(s => s[0]);
const MEAS = [['peso', 'Peso', 'kg'], ['gordura', '% Gordura', '%'], ['massaMagra', 'Massa magra', 'kg'], ['cintura', 'Cintura', 'cm'], ['pas', 'PA sistólica', 'mmHg'], ['pad', 'PA diastólica', 'mmHg'], ['glicemia', 'Glicemia', 'mg/dL']];
const EXAMS = [['glicemia', 'Glicemia jejum', 'mg/dL'], ['hba1c', 'HbA1c', '%'], ['tg', 'Triglicerídeos', 'mg/dL'], ['ldl', 'LDL', 'mg/dL'], ['hdl', 'HDL', 'mg/dL'], ['tfge', 'TFGe', 'mL/min'], ['vitd', 'Vitamina D', 'ng/mL']];
const LBL = Object.fromEntries([...MEAS, ...EXAMS].map(m => [m[0], [m[1], m[2]]]));
const GOALS = ['Emagrecimento', 'Ganho de massa', 'Recomposição corporal', 'Saúde metabólica', 'Performance', 'Longevidade'];
const LIB = [['Agachamento livre', 'Pernas'], ['Leg press 45°', 'Pernas'], ['Cadeira extensora', 'Pernas'], ['Mesa flexora', 'Pernas'], ['Levantamento terra romeno', 'Posterior'], ['Elevação pélvica', 'Glúteos'], ['Afundo', 'Pernas'], ['Panturrilha em pé', 'Pernas'], ['Supino reto', 'Peito'], ['Supino inclinado halteres', 'Peito'], ['Flexão de braço', 'Peito'], ['Remada curvada', 'Costas'], ['Puxada frontal', 'Costas'], ['Remada baixa', 'Costas'], ['Desenvolvimento halteres', 'Ombros'], ['Elevação lateral', 'Ombros'], ['Rosca direta', 'Bíceps'], ['Tríceps corda', 'Tríceps'], ['Prancha', 'Core'], ['Abdominal infra', 'Core'], ['Caminhada inclinada', 'Cardio'], ['Bike intervalada', 'Cardio']];

const S = { me: null, my: null, pat: null, list: null, D: null, dirty: false, session: null, timer: null };

// ---------- infraestrutura ----------
async function api(method, url, body) {
  let r;
  try { r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { throw new Error('Sem conexão. Verifique a internet e tente de novo.'); }
  let j = {}; try { j = await r.json(); } catch (e) { /* sem corpo */ }
  if (r.status === 401 && !/\/api\/(login|signup|password|me)$/.test(url)) { S.me = null; location.hash = '#/login'; }
  if (!r.ok) throw new Error(j.error || 'Algo deu errado. Tente de novo.');
  return j;
}
let tt;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(tt); tt = setTimeout(() => { t.className = ''; }, 2800); }
const go = h => { if (location.hash === h) route(); else location.hash = h; };
const parts = () => (location.hash.replace(/^#\/?/, '') || '').split('/');
function busy(btn, on, label) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.t = btn.textContent; btn.textContent = label || 'Salvando…'; } else if (btn.dataset.t) btn.textContent = btn.dataset.t; }
const pwField = (id, label, ac) => `<label class="f" for="${id}">${label}<span class="pwrow"><input id="${id}" type="password" autocomplete="${ac}" required><button type="button" data-eye="${id}" aria-label="Mostrar senha">Mostrar</button></span></label>`;
function bindEyes(root) { (root || app).querySelectorAll('[data-eye]').forEach(b => { b.onclick = () => { const i = document.getElementById(b.dataset.eye); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Ocultar' : 'Mostrar'; }; }); }

// ---------- gráficos ----------
function drawCharts() {
  document.querySelectorAll('.chart[data-pts]').forEach(el => {
    const pts = JSON.parse(el.dataset.pts || '[]'), dark = document.body.classList.contains('sport');
    const W = el.clientWidth, H = el.clientHeight, m = { l: 40, r: 18, t: 16, b: 26 };
    if (pts.length < 2) { el.innerHTML = `<p style="color:var(--mut);font-size:14px;padding-top:70px;text-align:center;margin:0">Registre pelo menos 2 pesagens para ver a curva.</p>`; return; }
    const vs = pts.map(p => p.v), lo = Math.floor(Math.min(...vs) - 1), hi = Math.ceil(Math.max(...vs) + 1);
    const t0 = new Date(pts[0].d).getTime(), t1 = new Date(pts[pts.length - 1].d).getTime();
    const x = d => m.l + (W - m.l - m.r) * ((new Date(d).getTime() - t0) / Math.max(1, t1 - t0));
    const y = v => m.t + (H - m.t - m.b) * (1 - (v - lo) / Math.max(1, hi - lo));
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    const area = `${line}L${x(pts[pts.length - 1].d).toFixed(1)},${H - m.b}L${m.l},${H - m.b}Z`;
    const ink = dark ? '#FFD400' : '#000000', grid = dark ? '#262626' : '#e6e6e0', txt = dark ? '#a3a3a3' : '#5b5b5b';
    const fill = dark ? '#FFD400' : '#FFD400';
    const ticks = [lo, (lo + hi) / 2, hi].map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${grid}"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="${txt}">${nf(v, 0)}</text>`).join('');
    const last = pts[pts.length - 1];
    const lastX = x(last.d); let prevX = -1e9;
    const xl = pts.filter((p, i) => { const px = x(p.d); const keep = i === pts.length - 1 || (px - prevX >= 52 && lastX - px >= 52); if (keep) prevX = px; return keep; }).map(p => `<text x="${x(p.d)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="${txt}">${fmtD(p.d)}</text>`).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do peso"><defs><linearGradient id="g${el.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${fill}" stop-opacity="${dark ? .35 : .55}"/><stop offset="1" stop-color="${fill}" stop-opacity="0"/></linearGradient></defs>${ticks}<path d="${area}" fill="url(#g${el.id})"/><path d="${line}" fill="none" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>${pts.map(p => `<circle cx="${x(p.d)}" cy="${y(p.v)}" r="3.5" fill="${ink}"/>`).join('')}<circle cx="${lastX}" cy="${y(last.v)}" r="6" fill="${ink}" stroke="${dark ? '#000' : '#fff'}" stroke-width="2"/>${xl}</svg>`;
  });
}
window.addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(drawCharts, 150); });

// ---------- roteamento ----------
async function boot() {
  try { S.me = await api('GET', '/api/me'); } catch (e) { S.me = null; }
  window.addEventListener('hashchange', route);
  route();
}
function route() {
  document.querySelectorAll('.modal').forEach(m => m.remove());
  const [p0, p1] = parts();
  S.prevRoute = S.curRoute; S.curRoute = p0 + '/' + (p1 || '');
  if (!S.me) { if (p0 === 'convite') return viewSignup(p1); return viewLogin(); }
  if (S.me.mustChange) return viewForcePw();
  if (S.me.role === 'paciente') { document.body.className = 'sport'; return routeSport(p0); }
  document.body.className = 'team'; return routeTeam(p0, p1, parts()[2]);
}

// ---------- login / cadastro ----------
const ART = `<svg viewBox="0 0 600 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => `<path d="M${-200 + i * 90} 700 L${200 + i * 90} -100" stroke="#000" stroke-opacity="${(0.05 + i * 0.012).toFixed(3)}" stroke-width="${18 + i * 4}"/>`).join('')}</svg>`;
function authShell(form) {
  document.body.className = 'sport';
  app.innerHTML = `<div class="auth"><div class="auth-art">${ART}<div class="brand">VITALIS<small>Saúde Metabólica &amp; Performance</small></div><div class="claim"><h1>Mais energia.<br>Mais performance.<br>Mais vida.</h1><p>VitaFlow 90D: médico, nutricionista e personal acompanhando você todos os dias.</p></div></div><div class="auth-form">${form}</div></div>`;
  bindEyes();
}
const homeOf = me => (me.role === 'paciente' ? '#/hoje' : '#/painel');
function viewLogin() {
  authShell(`<form id="fLogin" novalidate><h2>Entrar</h2><p class="muted">Use o e-mail e a senha da sua conta Vitalis.</p>
    <label class="f" for="lEmail">E-mail<input id="lEmail" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required></label>
    ${pwField('lPw', 'Senha', 'current-password')}
    <button class="btn gold block" type="submit">Entrar</button><p id="lMsg" role="alert"></p>
    <p class="muted" style="font-size:14px">Paciente novo? Abra o link de convite que a equipe enviou. Esqueceu a senha? Peça à gestão da Vitalis uma senha provisória.</p></form>
    <section class="demo-pick" aria-labelledby="dpT"><h3 id="dpT">Conheça o app</h3><p class="muted">Entre na demonstração, sem senha e com dados fictícios. Escolha como quer ver:</p>
    <div class="demo-grid">${DEMO_ROLES.map(([r, l, d]) => `<button type="button" data-demo="${r}"><b>${l}</b><span>${d}</span></button>`).join('')}</div></section>`);
  bindDemo(app);
  $('#fLogin').onsubmit = async e => {
    e.preventDefault(); const b = e.submitter || $('#fLogin button[type=submit]');
    if (!$('#lEmail').value.trim() || !$('#lPw').value) { $('#lMsg').innerHTML = '<span class="err">Preencha e-mail e senha.</span>'; return; }
    busy(b, true, 'Entrando…');
    try { await api('POST', '/api/login', { email: $('#lEmail').value, password: $('#lPw').value }); S.me = await api('GET', '/api/me'); go(S.me.mustChange ? '#/' : homeOf(S.me)); }
    catch (err) { $('#lMsg').innerHTML = `<span class="err">${esc(err.message)}</span>`; busy(b, false); }
  };
}
const DEMO_ROLES = [['paciente', 'Aluno', 'App em modo esporte'], ['medico', 'Médico', 'Painel e prontuário'], ['nutri', 'Nutricionista', 'Plano e diário'], ['personal', 'Personal', 'Montador de treino'], ['admin', 'Gestão', 'Equipe e acessos']];
async function startDemo(role) {
  try { await api('POST', '/api/demo/start', { role }); S.me = await api('GET', '/api/me'); S.my = null; S.pat = null; S.D = null; S.list = null; history.replaceState(null, '', homeOf(S.me)); route(); window.scrollTo(0, 0); }
  catch (e) { toast(e.message, 1); }
}
function bindDemo(root) { root.querySelectorAll('[data-demo]').forEach(b => { b.onclick = () => startDemo(b.dataset.demo); }); }
// Barra fixa da demonstração: mostra que os dados são fictícios e troca de papel com um toque.
function demoBar() {
  if (!S.me || !S.me.demo) return '';
  return `<div class="demobar" role="region" aria-label="Demonstração"><span class="dl">DEMO</span><label class="sr" for="dRole">Ver como</label><select id="dRole">${DEMO_ROLES.map(([r, l]) => `<option value="${r}" ${S.me.role === r ? 'selected' : ''}>Ver como ${l}</option>`).join('')}</select><button type="button" id="dOut">Sair</button></div>`;
}
function bindDemoBar() { const s = $('#dRole'); if (!s) return; s.onchange = () => startDemo(s.value); $('#dOut').onclick = logout; }
// Dicas que explicam cada tela durante a demonstração.
const TIPS = {
  hoje: 'Tela inicial do aluno: o dia do programa (de 90), a sequência de dias registrados, os anéis da semana e o treino do dia. Comece pelo botão "Registrar meu dia".',
  treino: 'Fichas montadas pelo personal. Toque em um treino para começar: cada série marcada inicia o cronômetro de descanso.',
  sessao: 'Treino em andamento: marque cada série. O descanso conta sozinho e, no fim, você informa o esforço. O personal vê tudo.',
  diario: 'O diário leva 1 minuto: energia, sono, alimentação, água, treino, medidas e sintomas. Sintomas de alarme mostram na hora a orientação de emergência e avisam o médico.',
  saude: 'Seus números: curva de peso, pressão, glicemia, composição corporal e exames lançados pela equipe, com alertas em linguagem simples.',
  equipe: 'Chat direto com médico, nutricionista e personal, mais o download de todos os seus dados (LGPD).',
  painel: 'Painel da equipe: pacientes ordenados por prioridade (alertas críticos primeiro), com mensagens e tarefas pendentes. Toque em um paciente para abrir o prontuário.',
  painel360: 'Painel 360: risco cardiometabólico (IMC, HOMA-IR, TyG, síndrome metabólica), composição corporal, carga de treino (ACWR) e adesão, tudo calculado com o que médico, nutricionista e personal registram.',
  clinica: 'Clínica: anamnese médica e esportiva com PAR-Q e liberação para o treino, exames com tendência e documentos (receita, pedido de exames, atestado) prontos para imprimir.',
  nutricao: 'Nutrição: gasto energético com 7 equações, antropometria (Pollock, Durnin, Faulkner), montador de plano alimentar com base TACO e substituições automáticas, e o diário alimentar do paciente.',
  performance: 'Performance: avaliação física (VO2, 1RM, zonas de FC), periodização, carga de treino e progressão de cargas calculada das séries que o aluno registra.',
  plano: 'Plano terapêutico: metas da equipe com responsável e prazo; o progresso é calculado sozinho com os registros.',
  p: 'Prontuário compartilhado: o que o médico, a nutricionista e o personal registram aparece para todos. Use as abas para ver o diário, lançar medidas e exames, montar o treino e conversar com o paciente.',
  tarefas: 'Tarefas da sua função em todos os pacientes, com prazo. As vencidas aparecem em vermelho.',
  equipeA: 'Só a gestão vê: cadastro de profissionais com senha provisória, troca de senha e desativação.',
  acessos: 'Registro de acessos (LGPD): quem abriu ou alterou os dados de cada paciente, e quando.',
  conta: 'Seus dados de acesso.'
};
function tipHTML(key) {
  if (!S.me || !S.me.demo || !TIPS[key]) return '';
  let off = {}; try { off = JSON.parse(sessionStorage.getItem('vtips') || '{}'); } catch (e) { /* opcional */ }
  if (off[key]) return '';
  return `<div class="tip" data-tip="${key}"><b>Como funciona</b><p>${TIPS[key]}</p><button type="button" aria-label="Fechar dica">Entendi</button></div>`;
}
function bindTips() { document.querySelectorAll('.tip button').forEach(b => { b.onclick = () => { const k = b.parentNode.dataset.tip; let off = {}; try { off = JSON.parse(sessionStorage.getItem('vtips') || '{}'); off[k] = 1; sessionStorage.setItem('vtips', JSON.stringify(off)); } catch (e) { /* opcional */ } b.parentNode.remove(); }; }); }

const TERMO = `<div class="legal" tabindex="0"><b>Termo de consentimento (LGPD, versão 2026-12-v1)</b><br>Autorizo a Vitalis a tratar meus dados de saúde (diário, medidas, exames, treinos e mensagens) com a finalidade exclusiva de acompanhamento no programa VitaFlow 90D, pela equipe de saúde responsável (médico, nutricionista e personal). Os dados não são vendidos nem compartilhados com terceiros para publicidade. Posso baixar todos os meus dados a qualquer momento pelo app e pedir correção ou exclusão à equipe. Todo acesso da equipe aos meus dados fica registrado. Os dados ficam em servidores de nuvem contratados pela Vitalis, que podem estar fora do Brasil, com criptografia em trânsito e acesso restrito; concordo com essa transferência internacional (LGPD, art. 33). O app não substitui atendimento de emergência: em caso de urgência ligo 192.</div>`;
async function viewSignup(code) {
  let info = null, msg = '';
  try { info = await api('GET', '/api/invite/' + encodeURIComponent(code || '')); } catch (e) { msg = e.message; }
  if (!info) return authShell(`<div><h2>Convite</h2><p class="err">${esc(msg || 'Convite inválido')}</p><p class="muted">Peça um novo link à equipe ou <a href="#/login">entre com sua conta</a>.</p></div>`);
  authShell(`<form id="fSign" novalidate><h2>Criar sua conta</h2><p class="muted">Ficha ${esc(info.code)} · VitaFlow 90D</p>
    <label class="f" for="sName">Como quer ser chamado<input id="sName" autocomplete="given-name" maxlength="80" required></label>
    <label class="f" for="sEmail">E-mail<input id="sEmail" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required></label>
    ${pwField('sPw', 'Senha (mínimo 8 caracteres)', 'new-password')}
    ${TERMO}<label class="consent" for="sOk"><input type="checkbox" id="sOk"> Li e concordo com o termo de consentimento.</label>
    <button class="btn gold block" type="submit">Começar meus 90 dias</button><p id="sMsg" role="alert"></p></form>`);
  $('#fSign').onsubmit = async e => {
    e.preventDefault(); const b = e.submitter || $('#fSign button[type=submit]'); busy(b, true, 'Criando…');
    try { await api('POST', '/api/signup', { invite: code, name: $('#sName').value, email: $('#sEmail').value, password: $('#sPw').value, consent: $('#sOk').checked }); S.me = await api('GET', '/api/me'); go('#/hoje'); }
    catch (err) { $('#sMsg').innerHTML = `<span class="err">${esc(err.message)}</span>`; busy(b, false); }
  };
}
function viewForcePw() {
  authShell(`<form id="fPw" novalidate><h2>Crie sua senha</h2><p class="muted">Primeiro acesso: troque a senha provisória por uma só sua.</p>
    ${pwField('pCur', 'Senha provisória', 'current-password')}
    ${pwField('pNew', 'Nova senha (mínimo 8)', 'new-password')}
    <button class="btn gold block" type="submit">Salvar e entrar</button><p id="pMsg" role="alert"></p>
    <p class="muted" style="font-size:14px"><button type="button" class="link" id="pOut">Sair</button></p></form>`);
  $('#pOut').onclick = logout;
  $('#fPw').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', '/api/password', { current: $('#pCur').value, next: $('#pNew').value }); S.me.mustChange = false; toast('Senha criada'); go(homeOf(S.me)); }
    catch (err) { $('#pMsg').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
  };
}
async function logout() { try { await api('POST', '/api/logout', {}); } catch (e) { /* já saiu */ } S.me = null; S.my = null; S.pat = null; S.D = null; go('#/login'); }

// =====================================================================
// MODO ESPORTE · PACIENTE
// =====================================================================
const IC = {
  hoje: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  treino: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  diario: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  saude: '<path d="M20.8 8.6a5 5 0 0 0-8.8-3.2 5 5 0 0 0-8.8 3.2c0 5.4 8.8 11.4 8.8 11.4s8.8-6 8.8-11.4z"/><path d="M3.5 12h4l2-3 3 6 2-3h6"/>',
  equipe: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.5a5 5 0 0 1 6 5"/>'
};
const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;

async function loadMy(force) { if (!S.my || force) S.my = await api('GET', '/api/my'); return S.my; }
function sportShell(tab, body) {
  const unread = (S.my.messages || []).filter(m => !m.from_patient && !m.read_at).length;
  const tabs = [['hoje', 'Hoje'], ['treino', 'Treino'], ['diario', 'Diário'], ['saude', 'Saúde'], ['equipe', 'Equipe']];
  app.innerHTML = `${demoBar()}<main class="sp">${tipHTML(tab === 'treino' && parts()[0] === 'sessao' ? 'sessao' : tab)}${body}</main><nav class="nav" aria-label="Navegação">${tabs.map(([k, l]) => `<a href="#/${k}" class="${tab === k ? 'on' : ''}" ${tab === k ? 'aria-current="page"' : ''}>${icon(k)}${l}${k === 'equipe' && unread ? `<span class="badge">${unread}</span>` : ''}</a>`).join('')}</nav><div id="timerSlot"></div>`;
  drawCharts(); paintTimer(); bindDemoBar(); bindTips();
}
async function routeSport(p0) {
  try { await loadMy(!S.my); } catch (e) { app.innerHTML = `<main class="sp"><p class="err">${esc(e.message)}</p><button class="btn gold" id="out">Sair</button></main>`; $('#out').onclick = logout; return; }
  const v = { hoje: sHoje, treino: sTreino, diario: sDiario, saude: sSaude, equipe: sEquipe, sessao: sSessao }[p0];
  if (!v) return go('#/hoje');
  v();
}
function stats() {
  const my = S.my, t = today(), byDate = Object.fromEntries(my.days.map(d => [d.date, d.data]));
  const start = my.patient.startDate || t, dayN = Math.min(90, Math.max(1, diff(start, t) + 1));
  let streak = 0, cur = byDate[t] ? t : addDays(t, -1);
  while (byDate[cur]) { streak++; cur = addDays(cur, -1); }
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const wk = last7.map(d => byDate[d]).filter(Boolean);
  const avg = k => { const v = wk.map(d => d[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const treinos = wk.filter(d => d.treino === 'feito' || d.treino === 'parcial').length;
  const plano = wk.filter(d => d.dieta === 'plano').length;
  const doneNames = my.days.filter(d => d.data.treinoNome).sort((a, b) => (a.date < b.date ? 1 : -1));
  let next = my.workouts[0] || null;
  if (doneNames.length && my.workouts.length) { const i = my.workouts.findIndex(w => w.name === doneNames[0].data.treinoNome); next = my.workouts[(i + 1) % my.workouts.length]; }
  return { byDate, dayN, streak, last7, treinos, plano, sono: avg('sono'), agua: avg('agua'), next, todayDone: !!byDate[t], todayData: byDate[t] };
}
const ring = (val, max, label, txt, color) => { const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, (val || 0) / max)); return `<div class="ring"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" fill="none" stroke="#262626" stroke-width="7"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 32 32)"/></svg><b>${txt}</b><span>${label}</span></div>`; };
const alertsHTML = list => list.map(a => `<div class="alert ${a.sev}"><div>${a.sev === 'crit' ? '<b>Atenção</b>' : ''}${esc(a.text)}</div></div>`).join('');
const letterOf = w => esc((w.name.trim().split(/\s+/).pop() || 'T').slice(0, 1).toUpperCase());

function sHoje() {
  const st = stats(), my = S.my, name = (S.me.name || '').split(' ')[0];
  const lastMsg = (my.messages || []).find(m => !m.from_patient);
  const w = st.next;
  sportShell('hoje', `
    <div class="sp-top"><div class="brand">VITALIS</div><span class="chip">${esc(my.patient.goal || 'VitaFlow 90D')}</span></div>
    <section class="hero"><svg class="stripes" viewBox="0 0 200 200" aria-hidden="true">${[0, 1, 2, 3, 4].map(i => `<path d="M${i * 40 - 60} 220 L${i * 40 + 80} -20" stroke="#000" stroke-width="16"/>`).join('')}</svg>
      <div class="lbl">Bora, ${esc(name)}. VitaFlow 90D</div>
      <div class="big">DIA ${st.dayN}<small>/90</small></div>
      <div class="bar90"><i style="width:${(st.dayN / 90 * 100).toFixed(1)}%"></i></div>
      <div class="meta"><span>${st.dayN >= 90 ? 'Linha de chegada!' : `${90 - st.dayN} dias para a linha de chegada`}</span><span>Início ${fmtD(my.patient.startDate)}</span></div></section>
    ${alertsHTML(my.alerts)}
    ${st.todayData && st.todayData.sint && st.todayData.sint.some(s => REDS.includes(s)) ? emergHTML() : ''}
    <section class="streak"><div class="n">${st.streak}</div><div><b>${st.streak === 1 ? 'dia seguido' : 'dias seguidos'}</b><span>${st.todayDone ? 'Hoje já registrado' : 'Registre hoje para manter'}</span></div>
      <div class="dots" aria-label="Últimos 7 dias">${st.last7.map(d => `<i class="${st.byDate[d] ? 'on' : ''} ${d === today() ? 'today' : ''}" title="${WD[new Date(d + 'T12:00').getDay()]} ${fmtD(d)}"></i>`).join('')}</div></section>
    <div class="rings">${ring(st.treinos, 4, 'treinos/7d', `${st.treinos}/4`, '#FFD400')}${ring(st.plano, 7, 'no plano', `${st.plano}/7`, '#FFFFFF')}${ring(st.sono, 8, 'sono médio', st.sono == null ? '–' : nf(st.sono) + 'h', '#FFD400')}${ring(st.agua, 8, 'copos/dia', st.agua == null ? '–' : nf(st.agua, 0), '#FFFFFF')}</div>
    <a class="btn ${st.todayDone ? 'ghost' : 'gold'} block" href="#/diario" style="margin-bottom:14px">${st.todayDone ? 'Editar o registro de hoje' : 'Registrar meu dia'}</a>
    <div class="card"><h3>Treino de hoje</h3>${w ? `<button class="wo next" data-wid="${esc(w.id)}"><span class="lt">${letterOf(w)}</span><span><b>${esc(w.name)}</b><span>${esc(w.focus || '')}${w.focus ? ' · ' : ''}${w.exercises.length} exercícios</span></span><span class="go">COMEÇAR</span></button>` : '<p class="sub" style="margin:0">Seu personal ainda vai montar sua ficha de treino.</p>'}</div>
    ${lastMsg ? `<div class="card"><h3>Recado da equipe</h3><p style="margin:0 0 6px">${esc(lastMsg.text)}</p><p class="sub" style="margin:0">${esc(ROLE[lastMsg.role] || '')} · ${fmtDT(lastMsg.created_at)}</p></div>` : ''}`);
  const a = app.querySelector('.wo[data-wid]'); if (a) a.onclick = () => startSession(a.dataset.wid);
}
const emergHTML = () => `<section class="emerg" role="alert"><h3>Sinal de alarme</h3><p style="margin:0 0 6px">Dor no peito, falta de ar, desmaio, palpitação forte ou dor abdominal intensa precisam de avaliação imediata.</p><div class="tel">LIGUE 192</div><p style="margin:6px 0 0">SAMU, ou vá ao pronto-socorro mais próximo. Não espere a resposta da equipe pelo app.</p></section>`;

// ----- treino -----
function sTreino() {
  const st = stats(), my = S.my;
  const hist = my.days.filter(d => d.data.treino === 'feito' || d.data.treino === 'parcial').slice(0, 8);
  sportShell('treino', `<h1 class="pagehd">Treino<small>Ficha montada pelo seu personal. Toque para começar.</small></h1>
    ${my.workouts.length ? my.workouts.map(w => `<button class="wo ${st.next && st.next.id === w.id ? 'next' : ''}" data-wid="${esc(w.id)}"><span class="lt">${letterOf(w)}</span><span><b>${esc(w.name)}</b><span>${esc(w.focus || '')}${w.focus ? ' · ' : ''}${w.exercises.length} exercícios${st.next && st.next.id === w.id ? ' · próximo' : ''}</span></span><span class="go">COMEÇAR</span></button>`).join('') : '<div class="card"><p class="sub" style="margin:0">Nenhum treino cadastrado ainda. Seu personal monta a ficha pela área da equipe.</p></div>'}
    <div class="card"><h3>Últimas sessões</h3>${hist.length ? `<ul class="list">${hist.map(d => `<li><span>${fmtD(d.date)} · ${esc(d.data.treinoNome || 'Treino')}</span><span class="v">${d.data.min ? d.data.min + ' min' : ''}${d.data.pse != null ? ' · PSE ' + d.data.pse : ''}</span></li>`).join('')}</ul>` : '<p class="sub" style="margin:0">Suas sessões concluídas aparecem aqui.</p>'}</div>`);
  app.querySelectorAll('button.wo').forEach(b => { b.onclick = () => startSession(b.dataset.wid); });
}
function saveSession() { try { sessionStorage.setItem('vs_session', JSON.stringify(S.session)); } catch (e) { /* opcional */ } }
function startSession(wid) {
  if (!S.session || S.session.wid !== wid) S.session = { wid, start: Date.now(), done: {} };
  saveSession(); go('#/sessao');
}
function sSessao() {
  if (!S.session) { try { S.session = JSON.parse(sessionStorage.getItem('vs_session') || 'null'); } catch (e) { S.session = null; } }
  const w = S.session && S.my.workouts.find(x => x.id === S.session.wid);
  if (!w) return go('#/treino');
  const total = w.exercises.reduce((a, e) => a + e.sets, 0), done = Object.values(S.session.done).reduce((a, arr) => a + arr.filter(Boolean).length, 0);
  sportShell('treino', `<div class="sp-top"><a href="#/treino" class="chip">Voltar</a><span class="chip">${done}/${total} séries</span></div>
    <h1 class="pagehd">${esc(w.name)}<small>${esc(w.focus || '')}</small></h1>
    <div class="bar90 dark" style="margin-top:0;background:#1a1a1a"><i style="width:${total ? (done / total * 100).toFixed(0) : 0}%"></i></div>
    ${w.exercises.map((e, i) => { const ds = S.session.done[i] || []; const all = ds.filter(Boolean).length >= e.sets; return `<section class="ex ${all ? 'done' : ''}"><div class="ex-h"><span class="n">${i + 1}</span><div><b>${esc(e.name)}</b><span>${e.sets} × ${esc(e.reps)}${e.load ? ' · ' + esc(e.load) : ''}${e.rest ? ' · descanso ' + e.rest + 's' : ''}${e.group ? ' · ' + esc(e.group) : ''}</span>${e.notes ? `<span style="display:block;margin-top:4px">${esc(e.notes)}</span>` : ''}</div></div>
      <div class="sets">${Array.from({ length: e.sets }, (_, s) => `<button class="${ds[s] ? 'on' : ''}" data-ex="${i}" data-s="${s}" data-rest="${e.rest}" aria-pressed="${!!ds[s]}" aria-label="Série ${s + 1} de ${esc(e.name)}">${s + 1}</button>`).join('')}</div></section>`; }).join('')}
    <button class="btn gold block" id="finish" style="margin-top:6px">Concluir treino</button>`);
  app.querySelectorAll('.sets button').forEach(b => { b.onclick = () => {
    const i = +b.dataset.ex, s = +b.dataset.s; const arr = S.session.done[i] = S.session.done[i] || [];
    arr[s] = !arr[s]; saveSession();
    if (arr[s] && +b.dataset.rest > 0) startTimer(+b.dataset.rest);
    const y = window.scrollY; sSessao(); window.scrollTo(0, y);
  }; });
  $('#finish').onclick = () => finishModal(w, done, total);
}
function startTimer(sec) { if (S.timer) clearInterval(S.timer.iv); S.timer = { end: Date.now() + sec * 1000 }; S.timer.iv = setInterval(paintTimer, 250); paintTimer(); }
function paintTimer() {
  const slot = $('#timerSlot');
  if (!S.timer) { if (slot) slot.innerHTML = ''; return; }
  if (!slot || parts()[0] !== 'sessao') { clearInterval(S.timer.iv); S.timer = null; if (slot) slot.innerHTML = ''; return; }
  const left = Math.max(0, Math.ceil((S.timer.end - Date.now()) / 1000));
  if (!left) { clearInterval(S.timer.iv); S.timer = null; slot.innerHTML = ''; try { if (navigator.vibrate) navigator.vibrate(300); } catch (e) { /* opcional */ } toast('Descanso acabou. Próxima série!'); return; }
  slot.innerHTML = `<div class="timer" role="timer"><span>Descanso</span><b>${Math.floor(left / 60)}:${pad(left % 60)}</b><button id="skipT">Pular</button></div>`;
  $('#skipT').onclick = () => { clearInterval(S.timer.iv); S.timer = null; paintTimer(); };
}
function finishModal(w, done, total) {
  const mins = Math.max(1, Math.round((Date.now() - S.session.start) / 60000));
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="fmT"><h2 id="fmT">Treino concluído</h2><p style="margin:0 0 12px;color:var(--mut)">${done} de ${total} séries.</p>
    <p class="q">Esforço percebido <span>(0 leve · 10 máximo)</span></p><div class="scale" style="grid-template-columns:repeat(6,minmax(0,1fr))">${[0, 2, 4, 6, 8, 10].map(v => `<button data-pse="${v}" class="${v === 6 ? 'on' : ''}">${v}</button>`).join('')}</div>
    <label class="f" for="fmMin">Duração (min)<input id="fmMin" type="number" inputmode="numeric" value="${mins}"></label>
    <div class="row"><button class="btn ghost" id="fmX">Cancelar</button><button class="btn gold" id="fmOk" style="flex:1">Salvar sessão</button></div></div>`;
  document.body.appendChild(m);
  let pse = 6;
  m.querySelectorAll('[data-pse]').forEach(b => { b.onclick = () => { pse = +b.dataset.pse; m.querySelectorAll('[data-pse]').forEach(x => x.classList.toggle('on', x === b)); }; });
  $('#fmX').onclick = () => m.remove();
  $('#fmOk').onclick = async e => {
    const t = today(), prev = (S.my.days.find(d => d.date === t) || {}).data || {};
    busy(e.currentTarget, true);
    try {
      await api('PUT', '/api/my/days/' + t, { ...prev, treino: done >= total ? 'feito' : 'parcial', treinoNome: w.name, min: Number($('#fmMin').value) || mins, pse, series: done });
      m.remove(); S.session = null; try { sessionStorage.removeItem('vs_session'); } catch (err) { /* opcional */ }
      if (S.timer) { clearInterval(S.timer.iv); S.timer = null; }
      await loadMy(true); toast('Sessão salva. Mandou bem!'); go('#/hoje');
    } catch (err) { toast(err.message, 1); busy(e.currentTarget, false); }
  };
}

// ----- diário -----
function sDiario() {
  const [, dParam] = parts(); const date = /^\d{4}-\d{2}-\d{2}$/.test(dParam || '') && dParam <= today() ? dParam : today();
  if (!S.D || S.D.__date !== date) { const ex = (S.my.days.find(d => d.date === date) || {}).data || {}; S.D = { sint: [], agua: 0, ...JSON.parse(JSON.stringify(ex)), __date: date }; S.dirty = false; }
  const D = S.D;
  const sc = k => `<div class="scale">${[1, 2, 3, 4, 5].map(v => `<button data-k="${k}" data-v="${v}" class="${D[k] === v ? 'on' : ''}" aria-pressed="${D[k] === v}">${v}</button>`).join('')}</div>`;
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-k="${k}" data-s="${v}" class="${D[k] === v ? 'on' : ''}" aria-pressed="${D[k] === v}">${l}</button>`).join('')}</div>`;
  const red = (D.sint || []).some(s => REDS.includes(s)) || D.pas >= 180 || D.pad >= 120 || (D.glicemia != null && D.glicemia !== '' && D.glicemia < 70);
  const recent = S.my.days.slice(0, 10);
  const exists = S.my.days.some(d => d.date === date);
  sportShell('diario', `<h1 class="pagehd">Diário<small>${date === today() ? 'Hoje' : WD[new Date(date + 'T12:00').getDay()] + ' ' + fmtD(date)} · leva 1 minuto</small></h1>
    <label class="f" for="dDate">Dia<input id="dDate" type="date" value="${date}" max="${today()}"></label>
    ${red ? emergHTML() : ''}
    <div class="card"><h3>Como você está</h3>
      <p class="q">Energia <span>1 baixa · 5 alta</span></p>${sc('energia')}
      <p class="q">Humor</p>${sc('humor')}
      <p class="q">Qualidade do sono</p>${sc('sonoQ')}
      <div class="fields"><label class="f" for="dSono">Horas de sono<input id="dSono" data-n="sono" type="number" step="0.5" min="0" max="16" inputmode="decimal" value="${D.sono ?? ''}"></label></div></div>
    <div class="card"><h3>Alimentação</h3>
      <p class="q">Seguiu o plano?</p>${seg('dieta', [['plano', 'Sim'], ['parcial', 'Em parte'], ['fora', 'Não']])}
      <p class="q">Fome <span>1 pouca · 5 muita</span></p>${sc('fome')}
      <p class="q">Água <span>copos de 250 mL</span></p><div class="stepper"><button data-agua="-1" aria-label="Menos um copo">−</button><b>${D.agua || 0}</b><button data-agua="1" aria-label="Mais um copo">+</button><div class="cups">${Array.from({ length: 10 }, (_, i) => `<i class="${i < (D.agua || 0) ? 'on' : ''}"></i>`).join('')}</div></div></div>
    <div class="card"><h3>Movimento</h3>
      ${seg('treino', [['feito', 'Treinei'], ['parcial', 'Parte'], ['nao', 'Não'], ['descanso', 'Descanso']])}
      <div class="fields"><label class="f" for="dMin">Minutos<input id="dMin" data-n="min" type="number" min="0" inputmode="numeric" value="${D.min ?? ''}"></label><label class="f" for="dPse">Esforço 0–10<input id="dPse" data-n="pse" type="number" min="0" max="10" inputmode="numeric" value="${D.pse ?? ''}"></label><label class="f" for="dPassos">Passos<input id="dPassos" data-n="passos" type="number" min="0" inputmode="numeric" value="${D.passos ?? ''}"></label></div></div>
    <div class="card"><h3>Medidas <span style="font:500 14px Montserrat,sans-serif;text-transform:none;color:var(--mut)">se tiver</span></h3>
      <div class="fields"><label class="f" for="dPeso">Peso (kg)<input id="dPeso" data-n="peso" type="number" step="0.1" inputmode="decimal" value="${D.peso ?? ''}"></label><label class="f" for="dPas">Pressão máx.<input id="dPas" data-n="pas" type="number" inputmode="numeric" placeholder="120" value="${D.pas ?? ''}"></label><label class="f" for="dPad">Pressão mín.<input id="dPad" data-n="pad" type="number" inputmode="numeric" placeholder="80" value="${D.pad ?? ''}"></label><label class="f" for="dGli">Glicemia<input id="dGli" data-n="glicemia" type="number" inputmode="numeric" value="${D.glicemia ?? ''}"></label></div></div>
    <div class="card"><h3>Sintomas</h3><div class="chips">${SINT.map(([k, l, r]) => `<button data-sint="${k}" class="${r ? 'red' : ''} ${(D.sint || []).includes(k) ? 'on' : ''}" aria-pressed="${(D.sint || []).includes(k)}">${l}</button>`).join('')}</div>
      <label class="f" for="dNotas">Anotações do dia<textarea id="dNotas" maxlength="1000" placeholder="Como foi o dia, o que comeu fora do plano, algo para a equipe saber">${esc(D.notas || '')}</textarea></label></div>
    <div class="savebar"><button class="btn gold block" id="dSave">${exists ? 'Atualizar meu dia' : 'Salvar meu dia'}</button></div>
    <div class="card" style="margin-top:14px"><h3>Últimos registros</h3>${recent.length ? `<ul class="list">${recent.map(d => `<li><a href="#/diario/${d.date}" style="text-decoration:none">${WD[new Date(d.date + 'T12:00').getDay()]} ${fmtD(d.date)}${d.red ? ' · <span style="color:#ff5a4a">alarme</span>' : ''}</a><span class="v">${d.data.energia ? 'energia ' + d.data.energia : ''}${d.data.sono ? ' · ' + d.data.sono + 'h' : ''}</span></li>`).join('')}</ul>` : '<p class="sub" style="margin:0">Seu histórico aparece aqui.</p>'}</div>`);
  const rerender = () => { const y = window.scrollY; sDiario(); window.scrollTo(0, y); };
  app.querySelectorAll('[data-k][data-v]').forEach(b => { b.onclick = () => { D[b.dataset.k] = +b.dataset.v; S.dirty = true; rerender(); }; });
  app.querySelectorAll('[data-k][data-s]').forEach(b => { b.onclick = () => { D[b.dataset.k] = D[b.dataset.k] === b.dataset.s ? undefined : b.dataset.s; S.dirty = true; rerender(); }; });
  app.querySelectorAll('[data-agua]').forEach(b => { b.onclick = () => { D.agua = Math.max(0, Math.min(20, (D.agua || 0) + +b.dataset.agua)); S.dirty = true; rerender(); }; });
  app.querySelectorAll('[data-sint]').forEach(b => { b.onclick = () => { const k = b.dataset.sint; D.sint = (D.sint || []).includes(k) ? D.sint.filter(x => x !== k) : [...(D.sint || []), k]; S.dirty = true; rerender(); }; });
  app.querySelectorAll('[data-n]').forEach(i => { i.oninput = () => { D[i.dataset.n] = i.value === '' ? undefined : Number(i.value); S.dirty = true; }; i.onchange = () => { if (['pas', 'pad', 'glicemia'].includes(i.dataset.n)) rerender(); }; });
  $('#dNotas').oninput = e => { D.notas = e.target.value; S.dirty = true; };
  $('#dDate').onchange = e => { if (e.target.value) go('#/diario/' + e.target.value); };
  $('#dSave').onclick = async e => {
    const b = e.currentTarget; busy(b, true);
    try { const body = { ...D }; delete body.__date; const r = await api('PUT', '/api/my/days/' + date, body); S.dirty = false; await loadMy(true); S.D = null; toast(r.red ? 'Salvo. Veja o aviso de alarme.' : 'Dia salvo. Sequência mantida!'); if (r.red) { sDiario(); window.scrollTo(0, 0); } else go('#/hoje'); }
    catch (err) { toast(err.message, 1); busy(b, false); }
  };
}

// ----- saúde -----
function sSaude() {
  const my = S.my, L = my.latest || {}, A = my.latestAt || {};
  const vital = (k, label, unit, v) => `<div class="vital"><span>${label}</span><b>${v ?? nf(L[k])}${L[k] != null ? ` <small>${unit}</small>` : ''}</b><em>${A[k] ? 'em ' + fmtD(A[k]) : 'sem registro'}</em></div>`;
  const pts = (my.hist && my.hist.peso || []).map(p => ({ d: p.d, v: p.v }));
  const first = pts[0], last = pts[pts.length - 1];
  const exams = my.measures.filter(m => m.type === 'exam');
  sportShell('saude', `<h1 class="pagehd">Saúde<small>Seus números, medidos por você e pela equipe.</small></h1>
    ${alertsHTML(my.alerts)}
    <div class="card"><h3>Peso</h3>${first && last && pts.length > 1 ? `<p class="sub">${nf(first.v)} → <b style="color:var(--gold)">${nf(last.v)} kg</b> · ${last.v <= first.v ? '−' : '+'}${nf(Math.abs(last.v - first.v))} kg desde ${fmtD(first.d)}</p>` : ''}<div class="chart" id="cw" data-pts='${esc(JSON.stringify(pts))}'></div></div>
    <div class="vitals">${vital('pas', 'Pressão', 'mmHg', L.pas != null ? `${L.pas}/${L.pad ?? '–'}` : '–')}${vital('glicemia', 'Glicemia', 'mg/dL')}${vital('gordura', '% Gordura', '%')}${vital('cintura', 'Cintura', 'cm')}${vital('hba1c', 'HbA1c', '%')}${vital('massaMagra', 'Massa magra', 'kg')}</div>
    <div class="card"><h3>Exames</h3>${exams.length ? exams.map(e => `<p class="q" style="margin:10px 0 4px">${fmtD(e.date)}</p><ul class="list">${Object.entries(e.vals).map(([k, v]) => `<li><span>${esc((LBL[k] || [k])[0])}</span><span class="v">${nf(v)} ${esc((LBL[k] || ['', ''])[1])}</span></li>`).join('')}</ul>`).join('') : '<p class="sub" style="margin:0">Quando o médico lançar seus exames, eles aparecem aqui.</p>'}</div>`);
}

// ----- equipe (paciente) -----
function sEquipe() {
  const my = S.my, msgs = [...(my.messages || [])].reverse();
  sportShell('equipe', `<h1 class="pagehd">Equipe<small>Médico, nutricionista e personal. Respostas em horário comercial.</small></h1>
    <div class="msgs">${msgs.length ? msgs.map(m => `<div class="msg ${m.from_patient ? 'me' : ''}"><small>${m.from_patient ? 'Você' : esc(ROLE[m.role] || 'Equipe')} · ${fmtDT(m.created_at)}</small>${esc(m.text)}</div>`).join('') : '<p class="sub">Nenhuma mensagem ainda.</p>'}</div>
    <form id="mF" class="card" novalidate><label class="f" for="mT">Mensagem para a equipe<textarea id="mT" maxlength="1000" placeholder="Dúvida sobre o plano, o treino ou um exame"></textarea></label><button class="btn gold block" type="submit">Enviar</button><p class="sub" style="margin:10px 0 0">Para urgências, ligue 192. O app não é monitorado 24 horas.</p></form>
    <div class="card"><h3>Minha conta</h3><ul class="list"><li><span>${esc(S.me.name)}</span><span class="v" style="overflow-wrap:anywhere;white-space:normal">${esc(S.me.email)}</span></li><li><span>Ficha</span><span class="v">${esc(my.patient.code)}</span></li></ul>
      <div class="row" style="margin-top:12px"><a class="btn ghost" href="/api/my/export" download>Baixar meus dados</a><button class="btn ghost" id="chPw">Trocar senha</button><button class="btn ghost" id="out">Sair</button></div></div>`);
  if ((my.messages || []).some(m => !m.from_patient && !m.read_at)) api('POST', '/api/my/read', {}).then(() => { my.messages.forEach(m => { if (!m.from_patient) m.read_at = m.read_at || new Date().toISOString(); }); }).catch(() => {});
  $('#mF').onsubmit = async e => { e.preventDefault(); const t = $('#mT').value.trim(); if (!t) return; try { await api('POST', '/api/my/messages', { text: t }); await loadMy(true); sEquipe(); window.scrollTo(0, 0); toast('Mensagem enviada'); } catch (err) { toast(err.message, 1); } };
  $('#out').onclick = logout; $('#chPw').onclick = pwModal;
}
function pwModal() {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<form class="box" id="pwF" novalidate><h2>Trocar senha</h2>${pwField('pwC', 'Senha atual', 'current-password')}${pwField('pwN', 'Nova senha (mínimo 8)', 'new-password')}<p id="pwM"></p><div class="row"><button type="button" class="btn ghost" id="pwX">Cancelar</button><button class="btn ${document.body.classList.contains('sport') ? 'gold' : 'green'}" type="submit">Salvar</button></div></form>`;
  document.body.appendChild(m); bindEyes(m);
  $('#pwX').onclick = () => m.remove();
  $('#pwF').onsubmit = async e => { e.preventDefault(); try { await api('POST', '/api/password', { current: $('#pwC').value, next: $('#pwN').value }); m.remove(); toast('Senha alterada'); } catch (err) { $('#pwM').innerHTML = `<span class="err">${esc(err.message)}</span>`; } };
}

// =====================================================================
// EQUIPE
// =====================================================================
function teamShell(active, body) {
  const isAdmin = S.me.role === 'admin';
  const links = [['painel', 'Pacientes'], ['tarefas', 'Minhas tarefas'], ...(isAdmin ? [['equipe', 'Equipe'], ['acessos', 'Registro de acessos']] : []), ['conta', 'Minha conta']];
  app.innerHTML = `<div class="tm"><aside class="side"><div class="brand">VITALIS</div>${links.map(([k, l]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}">${l}</a>`).join('')}<div class="who"><b>${esc(S.me.name)}</b>${esc(ROLE[S.me.role])}</div></aside><main class="main">${demoBar()}${tipHTML(active === 'equipe' ? 'equipeA' : (parts()[0] === 'p' ? (TIPS[parts()[2]] ? parts()[2] : 'p') : active))}${body}</main></div>`;
  drawCharts(); bindDemoBar(); bindTips();
}
function routeTeam(p0, p1, p2) {
  const v = { painel: tPainel, p: () => tPaciente(p1, p2 || ((window.VPRO && VPRO.home[S.me.role]) || 'resumo')), tarefas: tTarefas, equipe: tEquipe, acessos: tAcessos, conta: tConta }[p0];
  if (!v) return go('#/painel');
  v();
}
const sevTag = s => `<span class="tag ${s}">${SEVL[s]}</span>`;

async function tPainel() {
  teamShell('painel', '<p>Carregando…</p>');
  let list; try { list = S.list = await api('GET', '/api/patients'); } catch (e) { return teamShell('painel', `<p class="err">${esc(e.message)}</p>`); }
  const act = list.filter(p => p.status === 'ativo');
  const nCrit = list.filter(p => p.alerts.some(a => a.sev === 'crit')).length, nHigh = list.filter(p => p.alerts.some(a => a.sev === 'high')).length;
  const nTasks = list.reduce((a, p) => a + p.tasks, 0), nUnread = list.reduce((a, p) => a + p.unread, 0);
  const sorted = [...list].sort((a, b) => score(b) - score(a));
  teamShell('painel', `<div class="hd"><div><h1>Pacientes</h1><p>${act.length} ${act.length === 1 ? 'ativo' : 'ativos'} no VitaFlow 90D · ordenados por prioridade</p></div><button class="btn green" id="newP">Novo paciente</button></div>
    <div class="kpis"><div class="kpi crit"><b>${nCrit}</b><span>com alerta crítico</span></div><div class="kpi"><b>${nHigh}</b><span>com alerta alto</span></div><div class="kpi"><b>${nUnread}</b><span>mensagens não lidas</span></div><div class="kpi"><b>${nTasks}</b><span>tarefas abertas</span></div></div>
    <div class="panel">${list.length ? `<label class="f" for="q" style="max-width:320px;margin-bottom:10px"><span class="sr">Buscar</span><input id="q" placeholder="Buscar por código ou iniciais"></label>
    <div class="scroll"><table><thead><tr><th>Paciente</th><th>Dia</th><th>Alertas</th><th>Diário</th><th>Peso</th><th>Pendências</th></tr></thead><tbody id="tb">${rows(sorted)}</tbody></table></div>` : '<h2>Nenhum paciente ainda</h2><p style="color:var(--mut);margin:0">Cadastre o primeiro em "Novo paciente", usando só código e iniciais. O sistema gera um link de convite para o paciente criar a conta dele.</p>'}</div>`);
  $('#newP').onclick = newPatientModal;
  const q = $('#q'); if (q) q.oninput = e => { const s = e.target.value.trim().toUpperCase(); $('#tb').innerHTML = rows(sorted.filter(p => !s || p.code.includes(s) || (p.initials || '').includes(s))); bindRows(); };
  bindRows();
  function bindRows() { app.querySelectorAll('tr[data-id]').forEach(tr => { tr.onclick = () => go('#/p/' + tr.dataset.id); tr.onkeydown = e => { if (e.key === 'Enter') go('#/p/' + tr.dataset.id); }; }); }
}
const score = p => p.alerts.reduce((a, x) => a + ({ crit: 100, high: 10, mod: 1 }[x.sev]), 0) + p.unread * 5 + p.flags * 8 + (p.status === 'ativo' ? 0.5 : -1000);
function rows(list) {
  return list.map(p => {
    const dayN = p.startDate ? Math.min(90, Math.max(1, diff(p.startDate, today()) + 1)) : '–';
    const top = p.alerts.slice(0, 2).map(a => `<span class="tag ${a.sev}" title="${esc(a.text)}">${esc(a.text.length > 34 ? a.text.slice(0, 32) + '…' : a.text)}</span>`).join('') + (p.alerts.length > 2 ? `<span class="tag">+${p.alerts.length - 2}</span>` : '');
    return `<tr class="click" data-id="${esc(p.id)}" tabindex="0"><td><span class="code">${esc(p.code)}</span> <span style="color:var(--mut)">${esc(p.initials)}</span>${p.status !== 'ativo' ? ` <span class="tag">${esc(p.status)}</span>` : ''}<div style="font-size:13px;color:var(--mut)">${esc(p.goal || '')}</div></td><td>${dayN}</td><td>${top || '<span class="tag ok">Sem alertas</span>'}</td><td>${p.linked ? (p.lastDay ? fmtD(p.lastDay) : 'nunca') : '<span class="tag">sem app</span>'}</td><td style="white-space:nowrap">${p.peso != null ? nf(p.peso) + ' kg' : '–'}</td><td>${p.unread ? `<span class="tag gold">${p.unread} msg</span>` : ''}${p.tasks ? `<span class="tag">${p.tasks} tarefa${p.tasks > 1 ? 's' : ''}</span>` : ''}${p.flags ? `<span class="tag high">${p.flags} sinalização</span>` : ''}</td></tr>`;
  }).join('');
}
function modal(html) { const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`; document.body.appendChild(m); m.addEventListener('click', e => { if (e.target === m) m.remove(); }); return m; }
function patientForm(p = {}) {
  return `<div class="fields">${p.id ? '' : '<label class="f" for="npCode">Código<input id="npCode" placeholder="VF-001" maxlength="20" autocapitalize="characters"></label>'}<label class="f" for="npIni">Iniciais<input id="npIni" maxlength="6" autocapitalize="characters" value="${esc(p.initials || '')}"></label>
    <label class="f" for="npSex">Sexo<select id="npSex"><option value="">Não informado</option><option value="F" ${p.sex === 'F' ? 'selected' : ''}>Feminino</option><option value="M" ${p.sex === 'M' ? 'selected' : ''}>Masculino</option></select></label>
    <label class="f" for="npAge">Idade<input id="npAge" type="number" min="12" max="110" value="${esc(p.age ?? '')}"></label>
    <label class="f" for="npGoal">Objetivo<select id="npGoal">${GOALS.map(g => `<option ${p.goal === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
    <label class="f" for="npStart">Início do programa<input id="npStart" type="date" value="${esc(p.start_date || today())}"></label>
    ${p.id ? `<label class="f" for="npStatus">Situação<select id="npStatus">${['ativo', 'pausado', 'concluido'].map(s => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${{ ativo: 'Ativo', pausado: 'Pausado', concluido: 'Concluído' }[s]}</option>`).join('')}</select></label>` : ''}</div>
    <label class="f" for="npRestr">Condições, medicações ou restrições relevantes<input id="npRestr" maxlength="300" value="${esc(p.restrictions || '')}"></label>
    <p style="font-size:13px;color:var(--mut);margin-top:-6px">Sem nome completo, CPF, telefone ou endereço: o paciente informa os próprios dados ao criar a conta.</p>`;
}
const readPatientForm = () => ({ code: $('#npCode') ? $('#npCode').value : undefined, initials: $('#npIni').value, sex: $('#npSex').value, age: $('#npAge').value, goal: $('#npGoal').value, startDate: $('#npStart').value, status: $('#npStatus') ? $('#npStatus').value : undefined, restrictions: $('#npRestr').value });
const inviteLink = code => `${location.origin}/#/convite/${code}`;
const copy = text => { try { navigator.clipboard.writeText(text).then(() => toast('Link copiado'), () => toast('Selecione e copie o link manualmente', 1)); } catch (e) { toast('Selecione e copie o link manualmente', 1); } };
function newPatientModal() {
  const m = modal(`<h2>Novo paciente</h2><form id="npF" novalidate>${patientForm()}<p id="npM"></p><div class="row"><button type="button" class="btn ghost" id="npX">Cancelar</button><button class="btn green" type="submit">Cadastrar</button></div></form>`);
  $('#npX').onclick = () => m.remove();
  $('#npF').onsubmit = async e => {
    e.preventDefault();
    try { const r = await api('POST', '/api/patients', readPatientForm());
      m.querySelector('.box').innerHTML = `<h2>Paciente cadastrado</h2><div class="invite"><p style="margin:0 0 6px">Envie este link ao paciente para ele criar a conta no app:</p><p style="margin:0 0 8px;overflow-wrap:anywhere"><b>${esc(inviteLink(r.invite_code))}</b></p><p style="margin:0">Código do convite: <code>${esc(r.invite_code)}</code></p></div><div class="row" style="margin-top:14px"><button class="btn ghost" id="cp">Copiar link</button><button class="btn green" id="op">Abrir ficha</button></div>`;
      $('#cp').onclick = () => copy(inviteLink(r.invite_code));
      $('#op').onclick = () => { m.remove(); go('#/p/' + r.id); };
    } catch (err) { $('#npM').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
  };
}

// ----- ficha do paciente -----
async function tPaciente(id, tab) {
  // Recarrega ao entrar na ficha; troca de aba da mesma ficha usa o que já está carregado.
  if (!S.pat || S.pat.patient.id !== id || S.prevRoute !== 'p/' + id) { teamShell('painel', '<p>Carregando…</p>'); try { S.pat = await api('GET', '/api/patients/' + id); } catch (e) { return teamShell('painel', `<p class="err">${esc(e.message)}</p><p><a href="#/painel">Voltar aos pacientes</a></p>`); } }
  const d = S.pat, p = d.patient;
  const dayN = p.start_date ? Math.min(90, Math.max(1, diff(p.start_date, today()) + 1)) : '–';
  const unread = d.messages.filter(m => m.from_patient && !m.read_at).length;
  const XT = (window.VPRO ? VPRO.tabs : []).filter(t => !t.roles || t.roles.includes(S.me.role));
  const T = [...XT.map(t => [t.key, t.label]), ['resumo', 'Resumo'], ['diario', 'Diário'], ['registros', 'Registros'], ['treino', 'Fichas de treino'], ['mensagens', 'Mensagens' + (unread ? ` (${unread})` : '')], ['tarefas', 'Tarefas'], ['dados', 'Dados']];
  const xt = XT.find(t => t.key === tab);
  const body = xt ? xt.render : ({ resumo: tpResumo, diario: tpDiario, registros: tpRegistros, treino: tpTreino, mensagens: tpMsgs, tarefas: tpTarefas, dados: tpDados }[tab] || tpResumo);
  teamShell('painel', `<p style="margin:0 0 8px"><a href="#/painel" style="color:var(--mut);font-weight:600;text-decoration:none">← Pacientes</a></p>
    <div class="hd"><div><h1>${esc(p.code)} <span style="color:var(--mut);font-weight:500">${esc(p.initials)}</span></h1><p>${[p.goal, p.sex === 'M' ? 'Masculino' : p.sex === 'F' ? 'Feminino' : '', p.age ? p.age + ' anos' : '', 'Dia ' + dayN + ' de 90', p.user_id ? 'App ativo' : 'Sem app'].filter(Boolean).map(esc).join(' · ')}</p></div><button class="btn ghost" id="reload">Atualizar</button></div>
    ${p.restrictions ? `<p class="invite" style="margin:0 0 16px">${esc(p.restrictions)}</p>` : ''}
    <nav class="tabs">${T.map(([k, l]) => `<a href="#/p/${esc(id)}/${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav><div id="tp"></div>`);
  $('#tp').innerHTML = body(d); drawCharts();
  $('#reload').onclick = () => { S.pat = null; tPaciente(id, tab); };
  const binder = xt ? xt.bind : { registros: bindRegistros, treino: bindTreino, mensagens: bindMsgs, tarefas: bindTarefas, dados: bindDados }[tab];
  if (binder) binder(d);
}
const refreshPat = async () => { const id = S.pat.patient.id; S.pat = await api('GET', '/api/patients/' + id); route(); };
function tpResumo(d) {
  const L = d.latest || {}, A = d.latestAt || {};
  const keys = ['peso', 'gordura', 'cintura', 'pas', 'glicemia', 'hba1c', 'tg', 'ldl', 'vitd'].filter(k => L[k] != null);
  const flags = d.flags.filter(f => !f.resolved);
  const notes = d.entries.filter(e => e.type === 'note').slice(0, 4);
  const pts = (d.hist.peso || []).map(p => ({ d: p.d, v: p.v }));
  return `<div class="grid2"><div class="panel"><h2>Alertas</h2>${[...flags.map(f => ({ sev: f.sev, text: f.text + ' (sinalizado por ' + (ROLE[f.role] || '') + ')' })), ...d.alerts].map(a => `<div class="al">${sevTag(a.sev)}<span>${esc(a.text)}</span></div>`).join('') || '<p style="color:var(--mut);margin:0">Nenhum alerta ativo.</p>'}<p style="font-size:12px;color:var(--mut);margin:10px 0 0">Valores de corte provisórios, em validação pelo diretor clínico.</p></div>
    <div class="panel"><h2>Últimos valores</h2>${keys.length ? `<ul class="tl">${keys.map(k => `<li style="display:flex;justify-content:space-between;gap:10px"><span>${esc(k === 'pas' ? 'Pressão' : LBL[k][0])}</span><span><b>${k === 'pas' ? `${L.pas}/${L.pad ?? '–'}` : nf(L[k])}</b> ${esc(LBL[k][1])} <span class="m">${fmtD(A[k])}</span></span></li>`).join('')}</ul>` : '<p style="color:var(--mut);margin:0">Sem medidas ainda.</p>'}</div></div>
    <div class="grid2"><div class="panel"><h2>Peso</h2><div class="chart" id="cwt" data-pts='${esc(JSON.stringify(pts))}'></div></div>
    <div class="panel"><h2>Últimas evoluções</h2>${notes.length ? `<ul class="tl">${notes.map(n => `<li><div class="m">${fmtD(n.date)} · ${esc(ROLE[n.role] || '')} · ${esc(n.author || '')}</div>${esc(n.text)}</li>`).join('')}</ul>` : '<p style="color:var(--mut);margin:0">Nenhuma evolução registrada.</p>'}</div></div>`;
}
function dayChips(v) {
  const c = [];
  if (v.energia) c.push('Energia ' + v.energia + '/5'); if (v.humor) c.push('Humor ' + v.humor + '/5');
  if (v.sono) c.push('Sono ' + v.sono + 'h' + (v.sonoQ ? ' (' + v.sonoQ + '/5)' : '')); if (v.dieta) c.push('Plano: ' + ({ plano: 'sim', parcial: 'em parte', fora: 'não' }[v.dieta]));
  if (v.agua) c.push(v.agua + ' copos'); if (v.treino) c.push('Treino: ' + ({ feito: 'feito', parcial: 'parcial', nao: 'não', descanso: 'descanso' }[v.treino]) + (v.treinoNome ? ' · ' + v.treinoNome : '') + (v.min ? ' · ' + v.min + ' min' : '') + (v.pse != null ? ' · PSE ' + v.pse : ''));
  if (v.passos) c.push(v.passos + ' passos'); if (v.peso) c.push(v.peso + ' kg'); if (v.pas) c.push('PA ' + v.pas + '/' + (v.pad || '–')); if (v.glicemia) c.push('Glicemia ' + v.glicemia);
  return c.map(x => `<span class="tag">${esc(x)}</span>`).join('') + (v.sint || []).map(s => `<span class="tag ${REDS.includes(s) ? 'crit' : 'mod'}">${esc(SINTL[s] || s)}</span>`).join('');
}
function tpDiario(d) {
  if (!d.patient.user_id) return `<div class="panel"><h2>Paciente ainda sem app</h2><p style="margin:0">O diário aparece aqui quando o paciente criar a conta. O link de convite está na aba Dados.</p></div>`;
  return `<div class="panel"><h2>Diário do paciente</h2>${d.days.length ? d.days.map(x => `<div class="dayrow ${x.red ? 'red' : ''}"><div><b>${fmtD(x.date)}</b><div style="font-size:13px;color:var(--mut)">${WD[new Date(x.date + 'T12:00').getDay()]}</div></div><div><div class="mini">${dayChips(x.data)}</div>${x.data.notas ? `<p style="margin:8px 0 0;font-size:15px">${esc(x.data.notas)}</p>` : ''}</div></div>`).join('') : '<p style="color:var(--mut);margin:0">Nenhum dia registrado ainda.</p>'}</div>`;
}
function tpRegistros(d) {
  const def = { medico: 'note', nutri: 'measure', personal: 'measure', admin: 'note' }[S.me.role] || 'note';
  return `<div class="grid2"><form class="panel" id="enF" novalidate><h2>Novo registro</h2>
    <div class="fields"><label class="f" for="enT">Tipo<select id="enT"><option value="note" ${def === 'note' ? 'selected' : ''}>Evolução / conduta</option><option value="measure" ${def === 'measure' ? 'selected' : ''}>Medidas</option><option value="exam">Exames</option></select></label><label class="f" for="enD">Data<input id="enD" type="date" value="${today()}" max="${today()}"></label></div>
    <div id="enVals"></div><label class="f" for="enX">Texto<textarea id="enX" maxlength="4000" placeholder="Evolução, conduta, orientações. Sem dados pessoais."></textarea></label>
    <button class="btn green" type="submit">Salvar registro</button><p id="enM"></p></form>
    <div class="panel"><h2>Histórico</h2><ul class="tl">${d.entries.map(e => `<li><div class="m">${fmtD(e.date)} · ${{ note: 'Evolução', measure: 'Medidas', exam: 'Exames' }[e.type]} · ${esc(ROLE[e.role] || '')} · ${esc(e.author || '')}${(e.author_id === S.me.id || S.me.role === 'admin') ? ` · <button class="link" data-del="${esc(e.id)}">excluir</button>` : ''}</div>${Object.keys(e.vals || {}).length ? `<div class="mini" style="margin:4px 0">${Object.entries(e.vals).map(([k, v]) => `<span class="tag">${esc((LBL[k] || [k])[0])}: ${nf(v)} ${esc((LBL[k] || ['', ''])[1])}</span>`).join('')}</div>` : ''}${e.text ? esc(e.text) : ''}</li>`).join('') || '<li style="color:var(--mut)">Nenhum registro.</li>'}</ul></div></div>`;
}
function bindRegistros() {
  const paint = () => { const t = $('#enT').value; const set = t === 'measure' ? MEAS : t === 'exam' ? EXAMS : []; $('#enVals').innerHTML = set.length ? `<div class="fields">${set.map(([k, l, u]) => `<label class="f" for="v_${k}">${l} (${u})<input id="v_${k}" data-v="${k}" type="number" step="any" inputmode="decimal"></label>`).join('')}</div>` : ''; };
  paint(); $('#enT').onchange = paint;
  $('#enF').onsubmit = async e => {
    e.preventDefault(); const vals = {}; app.querySelectorAll('[data-v]').forEach(i => { if (i.value !== '') vals[i.dataset.v] = Number(i.value); });
    try { await api('POST', `/api/patients/${S.pat.patient.id}/entries`, { type: $('#enT').value, date: $('#enD').value, text: $('#enX').value, vals }); toast('Registro salvo'); await refreshPat(); } catch (err) { $('#enM').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
  };
  app.querySelectorAll('[data-del]').forEach(b => { b.onclick = async () => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'confirmar exclusão'; return; } try { await api('DELETE', '/api/entries/' + b.dataset.del); toast('Registro excluído'); await refreshPat(); } catch (err) { toast(err.message, 1); } }; });
}
function tpTreino(d) {
  return `<div class="hd" style="margin-bottom:12px"><p style="margin:0">Fichas que o paciente vê no modo esporte, com séries, descanso e cronômetro.</p><button class="btn green" id="wNew">Novo treino</button></div>
    ${d.workouts.map(w => `<div class="wcard"><div class="row" style="justify-content:space-between"><div><b style="font-size:17px">${esc(w.name)}</b> <span style="color:var(--mut)">${esc(w.focus || '')}</span></div><div class="row"><button class="btn ghost" data-ed="${esc(w.id)}">Editar</button><button class="btn ghost" data-wd="${esc(w.id)}">Excluir</button></div></div>
      <div class="scroll"><table style="margin-top:8px"><thead><tr><th>Exercício</th><th>Séries</th><th>Reps</th><th>Carga</th><th>Descanso</th></tr></thead><tbody>${w.exercises.map(x => `<tr><td>${esc(x.name)}${x.notes ? `<div style="font-size:13px;color:var(--mut)">${esc(x.notes)}</div>` : ''}</td><td>${x.sets}</td><td>${esc(x.reps)}</td><td>${esc(x.load || '–')}</td><td>${x.rest}s</td></tr>`).join('')}</tbody></table></div></div>`).join('') || '<div class="panel"><p style="margin:0;color:var(--mut)">Nenhum treino. Crie Treino A, B e C para o paciente alternar.</p></div>'}`;
}
function bindTreino(d) {
  $('#wNew').onclick = () => workoutModal(null, d);
  app.querySelectorAll('[data-ed]').forEach(b => { b.onclick = () => workoutModal(d.workouts.find(w => w.id === b.dataset.ed), d); });
  app.querySelectorAll('[data-wd]').forEach(b => { b.onclick = async () => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmar'; return; } try { await api('DELETE', '/api/workouts/' + b.dataset.wd); toast('Treino excluído'); await refreshPat(); } catch (err) { toast(err.message, 1); } }; });
}
function workoutModal(w, d) {
  const ex = w ? JSON.parse(JSON.stringify(w.exercises)) : [];
  const letter = String.fromCharCode(65 + Math.min(25, d.workouts.length));
  const m = modal(`<h2>${w ? 'Editar treino' : 'Novo treino'}</h2><form id="wF" novalidate><div class="fields"><label class="f" for="wN">Nome<input id="wN" maxlength="40" value="${esc(w ? w.name : 'Treino ' + letter)}"></label><label class="f" for="wFo">Foco<input id="wFo" maxlength="60" placeholder="Inferiores + core" value="${esc(w ? w.focus || '' : '')}"></label></div>
    <label class="f" for="wLib">Adicionar da biblioteca<select id="wLib"><option value="">Escolher exercício…</option>${LIB.map(([n, g], i) => `<option value="${i}">${n} · ${g}</option>`).join('')}</select></label><div id="wEx"></div>
    <button type="button" class="btn ghost" id="wAdd" style="margin-bottom:14px">Exercício personalizado</button><p id="wM"></p><div class="row"><button type="button" class="btn ghost" id="wX">Cancelar</button><button class="btn green" type="submit">Salvar treino</button></div></form>`);
  m.querySelector('.box').style.maxWidth = '820px';
  const paint = () => { $('#wEx').innerHTML = ex.map((x, i) => `<div class="exrow"><label class="f">Exercício<input data-i="${i}" data-f="name" value="${esc(x.name)}"></label><label class="f">Séries<input data-i="${i}" data-f="sets" type="number" min="1" max="10" value="${x.sets}"></label><label class="f">Reps<input data-i="${i}" data-f="reps" value="${esc(x.reps)}"></label><label class="f">Carga<input data-i="${i}" data-f="load" value="${esc(x.load || '')}"></label><label class="f">Desc. (s)<input data-i="${i}" data-f="rest" type="number" step="15" min="0" value="${x.rest}"></label><button type="button" class="x" data-rm="${i}" aria-label="Remover">×</button></div>`).join('') || '<p style="color:var(--mut)">Adicione exercícios pela biblioteca ou personalizados.</p>';
    m.querySelectorAll('[data-f]').forEach(i => { i.oninput = () => { const f = i.dataset.f; ex[+i.dataset.i][f] = ['sets', 'rest'].includes(f) ? Number(i.value) : i.value; }; });
    m.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => { ex.splice(+b.dataset.rm, 1); paint(); }; }); };
  paint();
  $('#wLib').onchange = e => { const it = LIB[+e.target.value]; if (it) { ex.push({ name: it[0], group: it[1], sets: it[1] === 'Cardio' ? 1 : 3, reps: it[1] === 'Cardio' ? '20 min' : it[1] === 'Core' ? '40 s' : '10-12', load: '', rest: it[1] === 'Cardio' ? 0 : 60 }); paint(); } e.target.value = ''; };
  $('#wAdd').onclick = () => { ex.push({ name: '', sets: 3, reps: '10', load: '', rest: 60 }); paint(); };
  $('#wX').onclick = () => m.remove();
  $('#wF').onsubmit = async e => { e.preventDefault(); try { await api('POST', `/api/patients/${S.pat.patient.id}/workouts`, { id: w ? w.id : undefined, name: $('#wN').value, focus: $('#wFo').value, exercises: ex }); m.remove(); toast('Treino salvo'); await refreshPat(); } catch (err) { $('#wM').innerHTML = `<span class="err">${esc(err.message)}</span>`; } };
}
function tpMsgs(d) {
  if (!d.patient.user_id) return `<div class="panel"><h2>Paciente ainda sem app</h2><p style="margin:0">As mensagens chegam ao paciente depois que ele criar a conta.</p></div>`;
  return `<div class="panel" style="max-width:760px"><div>${[...d.messages].reverse().map(m => `<div style="padding:10px 12px;border-radius:12px;margin-bottom:8px;max-width:85%;overflow-wrap:anywhere;${m.from_patient ? 'background:#ececE6' : 'background:#FFD400;margin-left:auto'}"><div style="font-size:13px;color:var(--mut)">${m.from_patient ? 'Paciente' : esc((ROLE[m.role] || '') + ' · ' + (m.author || ''))} · ${fmtDT(m.created_at)}</div>${esc(m.text)}</div>`).join('') || '<p style="color:var(--mut)">Nenhuma mensagem.</p>'}</div>
    <form id="tmF" novalidate style="margin-top:12px"><label class="f" for="tmT">Mensagem para o paciente<textarea id="tmT" maxlength="2000"></textarea></label><button class="btn green" type="submit">Enviar ao app do paciente</button></form></div>`;
}
function bindMsgs() { const f = $('#tmF'); if (!f) return; f.onsubmit = async e => { e.preventDefault(); try { await api('POST', `/api/patients/${S.pat.patient.id}/messages`, { text: $('#tmT').value }); toast('Mensagem enviada'); await refreshPat(); } catch (err) { toast(err.message, 1); } }; }
function tpTarefas(d) {
  return `<div class="grid2"><div class="panel"><h2>Tarefas</h2><ul class="tl">${d.tasks.map(t => `<li style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" data-tk="${esc(t.id)}" ${t.done ? 'checked' : ''} style="width:22px;height:22px;accent-color:#000;flex:none" aria-label="Concluída"><div><span style="${t.done ? 'text-decoration:line-through;color:var(--mut)' : ''}">${esc(t.title)}</span><div class="m">${esc(ROLE[t.role])}${t.due ? ' · até ' + fmtD(t.due) : ''}${t.done ? ' · feita por ' + esc(t.done_name || '') : ''}</div></div></li>`).join('') || '<li style="color:var(--mut)">Nenhuma tarefa.</li>'}</ul>
    <form id="tkF" novalidate style="margin-top:12px"><label class="f" for="tkT">Nova tarefa<input id="tkT" maxlength="200" placeholder="Ex.: revisar exames e definir conduta"></label><div class="fields"><label class="f" for="tkR">Responsável<select id="tkR">${['medico', 'nutri', 'personal', 'admin'].map(r => `<option value="${r}" ${S.me.role === r ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select></label><label class="f" for="tkD">Prazo<input id="tkD" type="date"></label></div><button class="btn green" type="submit">Adicionar tarefa</button></form></div>
    <div class="panel"><h2>Sinalizar a equipe</h2><ul class="tl">${d.flags.map(f => `<li><div class="row" style="justify-content:space-between">${sevTag(f.sev)}${f.resolved ? '<span class="tag ok">Resolvido</span>' : `<button class="link" data-fl="${esc(f.id)}">marcar resolvido</button>`}</div><div style="margin-top:4px">${esc(f.text)}</div><div class="m">${esc(ROLE[f.role] || '')} · ${esc(f.author || '')} · ${fmtDT(f.created_at)}</div></li>`).join('') || '<li style="color:var(--mut)">Nenhuma sinalização.</li>'}</ul>
    <form id="flF" novalidate style="margin-top:12px"><label class="f" for="flT">Motivo<input id="flT" maxlength="500" placeholder="Ex.: queixa de tontura após treino"></label><label class="f" for="flS">Gravidade<select id="flS"><option value="mod">Moderado</option><option value="high">Alto</option><option value="crit">Crítico</option></select></label><button class="btn green" type="submit">Sinalizar</button></form></div></div>`;
}
function bindTarefas() {
  const id = S.pat.patient.id;
  app.querySelectorAll('[data-tk]').forEach(c => { c.onchange = async () => { try { await api('PATCH', '/api/tasks/' + c.dataset.tk, { done: c.checked }); await refreshPat(); } catch (e) { toast(e.message, 1); } }; });
  app.querySelectorAll('[data-fl]').forEach(b => { b.onclick = async () => { try { await api('PATCH', '/api/flags/' + b.dataset.fl, { resolved: true }); await refreshPat(); } catch (e) { toast(e.message, 1); } }; });
  $('#tkF').onsubmit = async e => { e.preventDefault(); try { await api('POST', `/api/patients/${id}/tasks`, { title: $('#tkT').value, role: $('#tkR').value, due: $('#tkD').value }); toast('Tarefa criada'); await refreshPat(); } catch (err) { toast(err.message, 1); } };
  $('#flF').onsubmit = async e => { e.preventDefault(); try { await api('POST', `/api/patients/${id}/flags`, { text: $('#flT').value, sev: $('#flS').value }); toast('Equipe sinalizada'); await refreshPat(); } catch (err) { toast(err.message, 1); } };
}
function tpDados(d) {
  const p = d.patient;
  return `<div class="grid2"><form class="panel" id="edF" novalidate><h2>Dados do paciente</h2>${patientForm(p)}<button class="btn green" type="submit">Salvar alterações</button><p id="edM"></p></form>
    <div class="panel"><h2>Acesso ao app</h2>${p.user_id ? '<p style="margin:0"><span class="tag ok">Conta ativa</span> O paciente já usa o app e aceitou o termo de consentimento.</p>' : p.invite_code ? `<div class="invite"><p style="margin:0 0 6px">Link de convite:</p><p style="margin:0 0 8px;overflow-wrap:anywhere"><b>${esc(inviteLink(p.invite_code))}</b></p><p style="margin:0">Código: <code>${esc(p.invite_code)}</code></p></div><div class="row" style="margin-top:12px"><button class="btn ghost" id="cpI">Copiar link</button><button class="btn ghost" id="nwI">Gerar novo convite</button></div>` : `<button class="btn ghost" id="nwI">Gerar convite</button>`}</div></div>`;
}
function bindDados(d) {
  const p = d.patient;
  $('#edF').onsubmit = async e => { e.preventDefault(); try { await api('PATCH', '/api/patients/' + p.id, readPatientForm()); toast('Dados atualizados'); await refreshPat(); } catch (err) { $('#edM').innerHTML = `<span class="err">${esc(err.message)}</span>`; } };
  const cp = $('#cpI'); if (cp) cp.onclick = () => copy(inviteLink(p.invite_code));
  const nw = $('#nwI'); if (nw) nw.onclick = async () => { try { await api('POST', `/api/patients/${p.id}/invite`, {}); toast('Novo convite gerado; o anterior deixou de valer'); await refreshPat(); } catch (err) { toast(err.message, 1); } };
}

// ----- tarefas, equipe, acessos, conta -----
async function tTarefas() {
  teamShell('tarefas', '<p>Carregando…</p>');
  try { const t = await api('GET', '/api/tasks');
    teamShell('tarefas', `<div class="hd"><div><h1>Minhas tarefas</h1><p>${S.me.role === 'admin' ? 'Todas as tarefas abertas da equipe' : 'Tarefas abertas para ' + esc(ROLE[S.me.role])}</p></div></div><div class="panel"><ul class="tl">${t.map(x => `<li style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" data-tk="${esc(x.id)}" style="width:22px;height:22px;accent-color:#000;flex:none" aria-label="Concluir"><div>${esc(x.title)}<div class="m">${x.code ? `<a href="#/p/${esc(x.patient_id)}/tarefas">${esc(x.code)}</a> · ` : ''}${esc(ROLE[x.role])}${x.due ? ' · até ' + fmtD(x.due) + (x.due < today() ? ' <span class="tag crit">vencida</span>' : '') : ''}</div></div></li>`).join('') || '<li style="color:var(--mut)">Nada pendente.</li>'}</ul></div>`);
    app.querySelectorAll('[data-tk]').forEach(c => { c.onchange = async () => { try { await api('PATCH', '/api/tasks/' + c.dataset.tk, { done: true }); toast('Tarefa concluída'); tTarefas(); } catch (e) { toast(e.message, 1); } }; });
  } catch (e) { teamShell('tarefas', `<p class="err">${esc(e.message)}</p>`); }
}
async function tEquipe() {
  let st; try { st = await api('GET', '/api/staff'); } catch (e) { return teamShell('equipe', `<p class="err">${esc(e.message)}</p>`); }
  teamShell('equipe', `<div class="hd"><div><h1>Equipe</h1><p>Contas de médico, nutricionista, personal e gestão.</p></div></div>
    <div class="grid2"><div class="panel"><h2>Profissionais</h2><div class="scroll"><table><thead><tr><th>Nome</th><th>Função</th><th>Situação</th><th></th></tr></thead><tbody>${st.map(u => `<tr><td><b>${esc(u.name)}</b><div style="font-size:13px;color:var(--mut);overflow-wrap:anywhere">${esc(u.email)}</div></td><td>${esc(ROLE[u.role])}</td><td>${u.active ? (u.must_change ? '<span class="tag mod">1º acesso pendente</span>' : '<span class="tag ok">Ativo</span>') : '<span class="tag">Inativo</span>'}</td><td style="white-space:nowrap">${u.id === S.me.id ? '<span style="color:var(--mut)">você</span>' : `<button class="link" data-rs="${esc(u.id)}">nova senha</button> · <button class="link" data-ac="${esc(u.id)}" data-on="${u.active ? 0 : 1}">${u.active ? 'desativar' : 'reativar'}</button>`}</td></tr>`).join('')}</tbody></table></div></div>
    <form class="panel" id="sfF" novalidate><h2>Adicionar profissional</h2><label class="f" for="sfN">Nome<input id="sfN" maxlength="80"></label><label class="f" for="sfE">E-mail<input id="sfE" type="email" autocapitalize="none"></label><label class="f" for="sfR">Função<select id="sfR">${['medico', 'nutri', 'personal', 'admin'].map(r => `<option value="${r}">${ROLE[r]}</option>`).join('')}</select></label><button class="btn green" type="submit">Criar conta</button><div id="sfM" style="margin-top:12px"></div></form></div>`);
  const showTemp = (email, pw) => `<div class="invite"><p style="margin:0 0 6px">Envie ao profissional, por um canal seguro:</p><p style="margin:0;overflow-wrap:anywhere">Endereço: <b>${esc(location.origin)}</b><br>Login: <b>${esc(email)}</b><br>Senha provisória: <code>${esc(pw)}</code></p><p style="margin:8px 0 0;font-size:13px">No primeiro acesso ele cria a própria senha. Esta senha não aparece de novo.</p></div>`;
  $('#sfF').onsubmit = async e => { e.preventDefault(); const email = $('#sfE').value.trim(); try { const r = await api('POST', '/api/staff', { name: $('#sfN').value, email, role: $('#sfR').value }); await tEquipe(); $('#sfM').innerHTML = showTemp(email, r.tempPassword); } catch (err) { $('#sfM').innerHTML = `<span class="err">${esc(err.message)}</span>`; } };
  app.querySelectorAll('[data-rs]').forEach(b => { b.onclick = async () => { const u = st.find(x => x.id === b.dataset.rs); try { const r = await api('PATCH', '/api/staff/' + u.id, { resetPassword: true }); await tEquipe(); $('#sfM').innerHTML = showTemp(u.email, r.tempPassword); } catch (err) { toast(err.message, 1); } }; });
  app.querySelectorAll('[data-ac]').forEach(b => { b.onclick = async () => { try { await api('PATCH', '/api/staff/' + b.dataset.ac, { active: b.dataset.on === '1' }); toast('Atualizado'); tEquipe(); } catch (err) { toast(err.message, 1); } }; });
}
const ACT = { login: 'Entrou', signup: 'Paciente criou conta', patient_view: 'Abriu ficha', patient_create: 'Cadastrou paciente', patient_update: 'Alterou dados', entry_create: 'Novo registro', entry_delete: 'Excluiu registro', message_send: 'Enviou mensagem', task_create: 'Criou tarefa', task_done: 'Concluiu tarefa', task_reopen: 'Reabriu tarefa', flag_create: 'Sinalizou', flag_resolve: 'Resolveu sinalização', workout_save: 'Salvou treino', workout_delete: 'Excluiu treino', staff_create: 'Criou profissional', staff_update: 'Alterou profissional', day_save: 'Paciente salvou diário', data_export: 'Paciente baixou dados', password_change: 'Trocou senha', invite_new: 'Gerou convite', record_create: 'Criou ficha clínica', record_update: 'Alterou ficha clínica', record_delete: 'Excluiu ficha clínica', meal_plan_send: 'Enviou plano alimentar', meal_plan_save: 'Salvou plano alimentar', meal_review: 'Avaliou refeição' };
async function tAcessos() {
  let a; try { a = await api('GET', '/api/audit'); } catch (e) { return teamShell('acessos', `<p class="err">${esc(e.message)}</p>`); }
  teamShell('acessos', `<div class="hd"><div><h1>Registro de acessos</h1><p>Quem viu ou alterou dados de cada paciente (LGPD). Últimos 300 eventos.</p></div></div><div class="panel"><div class="scroll"><table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Paciente</th></tr></thead><tbody>${a.map(x => `<tr><td style="white-space:nowrap">${fmtDT(x.at)}</td><td>${esc(x.name || '–')} <span style="color:var(--mut);font-size:13px">${esc(ROLE[x.role] || '')}</span></td><td>${esc(ACT[x.action] || x.action)}</td><td>${esc(x.code || '')}</td></tr>`).join('')}</tbody></table></div></div>`);
}
function tConta() {
  teamShell('conta', `<div class="hd"><div><h1>Minha conta</h1><p>${esc(S.me.name)} · ${esc(S.me.email)} · ${esc(ROLE[S.me.role])}</p></div></div><form class="panel" id="caF" novalidate style="max-width:480px"><h2>Trocar senha</h2>${pwField('caC', 'Senha atual', 'current-password')}${pwField('caN', 'Nova senha (mínimo 8)', 'new-password')}<div class="row"><button class="btn green" type="submit">Salvar</button><button type="button" class="btn ghost" id="caOut">Sair</button></div><p id="caM"></p></form>`);
  bindEyes();
  $('#caF').onsubmit = async e => { e.preventDefault(); try { await api('POST', '/api/password', { current: $('#caC').value, next: $('#caN').value }); $('#caM').innerHTML = '<span class="ok">Senha alterada.</span>'; } catch (err) { $('#caM').innerHTML = `<span class="err">${esc(err.message)}</span>`; } };
  $('#caOut').onclick = logout;
}

// Ponte para os módulos profissionais (pro.js): utilitários e estado compartilhados.
window.V = { $, app, esc, api, toast, go, parts, busy, modal, today, addDays, diff, fmtD, fmtDT, nf, WD, ROLE, LBL, LIB, S, sevTag, refreshPat, drawCharts, route };

window.addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
boot();
})();
