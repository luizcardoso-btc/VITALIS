// Regras de alerta clínico. Valores de corte PROVISÓRIOS: precisam do aval do diretor clínico.
// Cada regra pode ser ligada/desligada na Central de alertas (tabela alert_rules).
const MEAS_KEYS = ['peso', 'pas', 'pad', 'fc', 'glicemia', 'hba1c', 'insulina', 'homa', 'ct', 'ldl', 'hdl', 'tg', 'tgo', 'tgp', 'ggt', 'creat', 'tfge', 'ureia', 'hb', 'ferritina', 'tsh', 't4l', 'vitd', 'b12', 'pcr', 'gordura', 'massaMagra', 'cintura', 'quadril'];

const dayMs = 864e5;
const toISO = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const diffDays = (a, b) => Math.round((new Date(toISO(b)) - new Date(toISO(a))) / dayMs);

const RULES = [
  { key: 'alarme', sev: 'crit', cond: 'Sintoma de alarme', trig: 'Dor no peito, falta de ar, desmaio, dor abdominal forte ou palpitação no check-in', notify: 'Médico', conduct: 'Contato imediato. Orientar pronto-socorro / SAMU 192. Suspender treinos até avaliação médica.' },
  { key: 'crise_ha', sev: 'crit', cond: 'Crise hipertensiva', trig: 'PA ≥ 180/120', notify: 'Médico', conduct: 'Contato imediato; repetir a medida em repouso; orientar emergência se houver sintomas.' },
  { key: 'hipo', sev: 'crit', cond: 'Hipoglicemia', trig: 'Glicemia capilar < 70 mg/dL', notify: 'Médico', conduct: 'Regra dos 15 g de carboidrato; revisar medicação e plano alimentar.' },
  { key: 'glp1_abd', sev: 'crit', cond: 'GLP-1 + dor abdominal', trig: 'Dor abdominal forte em uso de agonista de GLP-1', notify: 'Médico', conduct: 'Suspeita de pancreatite: avaliação presencial urgente.' },
  { key: 'diabetes', sev: 'high', cond: 'Diabetes provável', trig: 'Glicemia de jejum ≥ 126 ou HbA1c ≥ 6,5%', notify: 'Médico + nutri', conduct: 'Confirmar com novo exame; consulta médica para conduta.' },
  { key: 'has', sev: 'high', cond: 'Hipertensão', trig: 'PA ≥ 140/90', notify: 'Médico + personal', conduct: 'Monitorar PA por 7 dias; ajustar intensidade de treino.' },
  { key: 'tg_grave', sev: 'high', cond: 'Hipertrigliceridemia grave', trig: 'TG ≥ 500 mg/dL', notify: 'Médico + nutri', conduct: 'Risco de pancreatite: dieta com restrição de gordura e conduta médica.' },
  { key: 'ldl', sev: 'high', cond: 'LDL muito elevado', trig: 'LDL ≥ 190 mg/dL', notify: 'Médico', conduct: 'Investigar hipercolesterolemia familiar.' },
  { key: 'hepatico', sev: 'high', cond: 'Alteração hepática', trig: 'TGP acima de 3× o limite (> 120 U/L)', notify: 'Médico', conduct: 'Rever medicações e suplementos; repetir exame.' },
  { key: 'renal', sev: 'high', cond: 'Função renal reduzida', trig: 'TFGe < 60', notify: 'Médico + nutri', conduct: 'Rever doses e a meta de proteína.' },
  { key: 'prediabetes', sev: 'mod', cond: 'Pré-diabetes', trig: 'Glicemia de jejum 100–125 ou HbA1c 5,7–6,4%', notify: 'Médico + nutri', conduct: 'Reforçar plano alimentar e treino; repetir exames no dia 90.' },
  { key: 'tireoide', sev: 'mod', cond: 'Tireoide', trig: 'TSH fora de 0,4–4,5', notify: 'Médico', conduct: 'Avaliar T4 livre e sintomas.' },
  { key: 'anemia', sev: 'mod', cond: 'Anemia', trig: 'Hb < 12 (mulheres) / < 13 (homens)', notify: 'Médico + nutri', conduct: 'Investigar ferro, B12 e perdas.' },
  { key: 'vitd', sev: 'mod', cond: 'Vitamina D baixa', trig: 'Vitamina D < 20 ng/mL', notify: 'Médico', conduct: 'Avaliar reposição.' },
  { key: 'perda_rapida', sev: 'mod', cond: 'Perda de peso acelerada', trig: '> 1,5% por semana', notify: 'Nutri + personal', conduct: 'Rever déficit calórico e proteína para preservar massa magra.' },
  { key: 'sono', sev: 'mod', cond: 'Sono insuficiente', trig: 'Média < 6 h nos últimos 5 registros', notify: 'Médico', conduct: 'Orientar higiene do sono; investigar causas.' },
  { key: 'abandono_treino', sev: 'mod', cond: 'Abandono de treino', trig: 'Sem treino registrado por 7 dias', notify: 'Personal', conduct: 'Contato do personal; ajustar a rotina de treinos.' },
  { key: 'sem_diario', sev: 'mod', cond: 'Sem check-in', trig: '3 dias ou mais sem check-in no app', notify: 'Equipe', conduct: 'Mensagem de incentivo pelo chat.' },
  { key: 'sem_registro', sev: 'mod', cond: 'Sem acompanhamento', trig: 'Nenhum registro há 7 dias', notify: 'Equipe', conduct: 'Verificar adesão ao programa.' }
];
const RULE = Object.fromEntries(RULES.map(r => [r.key, r]));

// Junta medidas/exames da equipe e medidas do check-in: último valor de cada item, com data e histórico.
function latestValues(entries, days) {
  const pts = [];
  for (const e of entries) if (e.type !== 'note') for (const k of MEAS_KEYS) if (e.vals && e.vals[k] != null && e.vals[k] !== '') pts.push({ k, v: Number(e.vals[k]), d: toISO(e.date) });
  for (const d of days) for (const k of ['peso', 'pas', 'pad', 'glicemia']) if (d.data && d.data[k] != null && d.data[k] !== '') pts.push({ k, v: Number(d.data[k]), d: toISO(d.date) });
  pts.sort((a, b) => (a.d < b.d ? -1 : 1));
  const latest = {}, at = {}, hist = {};
  for (const p of pts) { if (!Number.isFinite(p.v)) continue; (hist[p.k] = hist[p.k] || []).push(p); latest[p.k] = p.v; at[p.k] = p.d; }
  return { latest, at, hist };
}

function alertsFor(patient, entries, days, today, opts = {}) {
  today = toISO(today || new Date());
  const off = opts.disabled || new Set();
  const { latest: L, at, hist } = latestValues(entries, days);
  const out = [];
  const add = (key, text, patientText) => { if (off.has(key)) return; const r = RULE[key]; out.push({ key, sev: r.sev, cond: r.cond, text, notify: r.notify, conduct: r.conduct, patientText: patientText || null, akey: key + ':' + text }); };
  const nf = v => String(v).replace('.', ',');

  if (L.pas >= 180 || L.pad >= 120) add('crise_ha', `Pressão ${L.pas}/${L.pad} em ${fmt(at.pas)}: nível de crise`, 'Sua pressão está muito alta. Procure atendimento agora: ligue 192 se tiver dor no peito, falta de ar ou alteração na fala.');
  else if (L.pas >= 140 || L.pad >= 90) add('has', `Pressão elevada: ${L.pas}/${L.pad} em ${fmt(at.pas)}`, 'Sua pressão veio acima de 14 por 9. Meça de novo em repouso e registre no check-in. O médico foi avisado.');
  if (L.glicemia != null) {
    if (L.glicemia < 70) add('hipo', `Glicemia baixa: ${L.glicemia} mg/dL em ${fmt(at.glicemia)}`, 'Glicemia abaixo de 70. Coma 15 g de açúcar agora e meça de novo em 15 minutos.');
    else if (L.glicemia >= 126) add('diabetes', `Glicemia ${L.glicemia} mg/dL em ${fmt(at.glicemia)} (faixa de diabetes)`, 'Sua glicemia veio alta. O médico vai revisar com você.');
    else if (L.glicemia >= 100) add('prediabetes', `Glicemia de jejum ${L.glicemia} mg/dL (pré-diabetes)`);
  }
  if (L.hba1c >= 6.5) add('diabetes', `HbA1c ${nf(L.hba1c)}% (faixa de diabetes)`);
  else if (L.hba1c >= 5.7) add('prediabetes', `HbA1c ${nf(L.hba1c)}% (pré-diabetes)`);
  if (L.tg >= 500) add('tg_grave', `Triglicerídeos ${L.tg} mg/dL: risco de pancreatite`);
  if (L.ldl >= 190) add('ldl', `LDL ${L.ldl} mg/dL`);
  if (L.tgp > 120) add('hepatico', `TGP ${L.tgp} U/L (acima de 3× o limite)`);
  if (L.tfge != null && L.tfge < 60) add('renal', `TFGe ${L.tfge}: função renal reduzida`);
  if (L.tsh != null && (L.tsh < 0.4 || L.tsh > 4.5)) add('tireoide', `TSH ${nf(L.tsh)} fora da faixa`);
  if (L.hb != null && L.hb < (patient.sex === 'M' ? 13 : 12)) add('anemia', `Hemoglobina ${nf(L.hb)} g/dL`);
  if (L.vitd != null && L.vitd < 20) add('vitd', `Vitamina D ${L.vitd} ng/mL: deficiência`);

  const w = hist.peso || [];
  if (w.length >= 2) {
    const cur = w[w.length - 1];
    const prev = [...w].reverse().find(p => diffDays(p.d, cur.d) >= 6);
    if (prev) {
      const weeks = diffDays(prev.d, cur.d) / 7, rate = (prev.v - cur.v) / prev.v / weeks;
      if (rate > 0.015) add('perda_rapida', `Perda de peso rápida: ${(rate * 100).toFixed(1).replace('.', ',')}% por semana`, 'Você está perdendo peso mais rápido que o ideal. A nutricionista vai ajustar o plano.');
    }
  }

  const recent = days.filter(d => diffDays(d.date, today) <= 3 && d.red);
  if (recent.length) {
    const s = (recent[0].data.sint || []).filter(x => RED.includes(x));
    const glp1 = (opts.meds || []).some(m => /semaglutid|liraglutid|tirzepatid|dulaglutid|ozempic|wegovy|mounjaro|saxenda|victoza|glp/i.test(m.name || ''));
    if (glp1 && s.includes('abdome')) add('glp1_abd', `Dor abdominal forte em uso de GLP-1 (${fmt(recent[0].date)})`);
    if (s.length) add('alarme', `Sinal de alarme no check-in de ${fmt(recent[0].date)}: ${s.map(x => SINT[x]).join(', ')}`);
  }

  const sleeps = days.filter(d => d.data && d.data.sono != null && d.data.sono !== '').slice(0, 5);
  if (sleeps.length >= 5) { const avg = sleeps.reduce((a, d) => a + Number(d.data.sono), 0) / sleeps.length; if (avg < 6) add('sono', `Sono médio de ${avg.toFixed(1).replace('.', ',')} h nos últimos 5 registros`, 'Você está dormindo pouco. Tente deitar 30 minutos mais cedo esta semana.'); }

  if (patient.user_id && patient.start_date && diffDays(patient.start_date, today) >= 7 && opts.hasWorkouts) {
    const fromDays = days.filter(d => d.data && (d.data.treino === 'feito' || d.data.treino === 'parcial')).map(d => toISO(d.date));
    const lastT = [opts.lastSession, ...fromDays].filter(Boolean).map(toISO).sort().pop();
    if (!lastT || diffDays(lastT, today) >= 7) add('abandono_treino', lastT ? `Sem treino registrado há ${diffDays(lastT, today)} dias` : 'Nenhum treino registrado desde o início');
  }

  if (patient.user_id) {
    const lastDay = days.length ? days.map(d => toISO(d.date)).sort().pop() : null;
    if (!lastDay) add('sem_diario', 'Paciente com app, mas ainda sem check-in');
    else if (diffDays(lastDay, today) >= 3) add('sem_diario', `${diffDays(lastDay, today)} dias sem check-in`);
  }
  const lastEntry = entries.length ? entries.map(e => toISO(e.date)).sort().pop() : null;
  const lastAny = [lastEntry, ...days.map(d => toISO(d.date))].filter(Boolean).sort().pop();
  if (patient.status === 'ativo' && (!lastAny || diffDays(lastAny, today) >= 7)) add('sem_registro', lastAny ? `Sem nenhum registro há ${diffDays(lastAny, today)} dias` : 'Nenhum registro desde o cadastro');

  const order = { crit: 0, high: 1, mod: 2 };
  return out.sort((a, b) => order[a.sev] - order[b.sev]);
}

// Sintomas do check-in: RED = sinal de alarme; WATCH = a equipe avalia no dia.
const SINT = { peito: 'dor ou aperto no peito', ar: 'falta de ar fora do comum', desmaio: 'desmaio', abdome: 'dor abdominal forte e contínua', palpit: 'palpitação com mal-estar', cabeca: 'dor de cabeça', nausea: 'náusea', tontura: 'tontura', intestino: 'intestino preso', caimbra: 'cãibra', tremor: 'tremor e suor frio', cansaco: 'cansaço excessivo', ansiedade: 'ansiedade', insonia: 'insônia', dores: 'dor muscular forte', fome: 'fome fora de hora' };
const RED = ['peito', 'ar', 'desmaio', 'abdome', 'palpit'];
const WATCH = ['cabeca', 'nausea', 'tontura', 'intestino', 'caimbra', 'tremor'];

function isRedDay(data) {
  const s = data.sint || [];
  return s.some(x => RED.includes(x)) || data.pas >= 180 || data.pad >= 120 || (data.glicemia != null && data.glicemia !== '' && Number(data.glicemia) < 70);
}
// Triagem do check-in: vermelho (emergência) > atenção (equipe fala hoje) > ok.
function triage(data) {
  const s = data.sint || [];
  const reds = s.filter(x => RED.includes(x)).map(x => SINT[x]);
  if (reds.length) return { level: 'red', reason: `Você marcou: ${reds.join(', ')}.` };
  if (data.pas >= 180 || data.pad >= 120) return { level: 'red', reason: `Pressão ${data.pas}/${data.pad} em nível de crise.` };
  if (data.glicemia != null && data.glicemia !== '' && Number(data.glicemia) < 70) return { level: 'red', reason: `Glicemia de ${data.glicemia} mg/dL está baixa: consuma 15 g de açúcar agora.` };
  const why = [];
  if (data.pas >= 140 || data.pad >= 90) why.push(`pressão ${data.pas}/${data.pad}`);
  if (Number(data.glicemia) >= 180) why.push(`glicemia ${data.glicemia} mg/dL`);
  const w = s.filter(x => WATCH.includes(x)).map(x => SINT[x]); if (w.length) why.push(w.join(', '));
  if (data.energia != null && data.energia <= 2) why.push('energia baixa');
  if (data.sonoQ != null && data.sonoQ <= 2) why.push('sono ruim');
  if (why.length) return { level: 'watch', reason: `Notamos: ${why.join('; ')}.` };
  return { level: 'ok', reason: '' };
}

function fmt(d) { if (!d) return ''; const s = toISO(d); return s.slice(8, 10) + '/' + s.slice(5, 7); }

module.exports = { alertsFor, latestValues, isRedDay, triage, SINT, RED, WATCH, RULES, toISO, diffDays };
