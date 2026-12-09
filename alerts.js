// Regras de alerta clínico. Valores de corte PROVISÓRIOS: precisam do aval do diretor clínico.
const MEAS_KEYS = ['peso','pas','pad','glicemia','hba1c','tg','ldl','hdl','tfge','vitd','gordura','cintura','massaMagra'];

const dayMs = 864e5;
const toISO = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const diffDays = (a, b) => Math.round((new Date(toISO(b)) - new Date(toISO(a))) / dayMs);

// Junta medidas/exames da equipe e medidas do diário: último valor de cada item, com data e histórico.
function latestValues(entries, days) {
  const pts = [];
  for (const e of entries) if (e.type !== 'note') for (const k of MEAS_KEYS) if (e.vals && e.vals[k] != null && e.vals[k] !== '') pts.push({ k, v: Number(e.vals[k]), d: toISO(e.date) });
  for (const d of days) for (const k of ['peso','pas','pad','glicemia']) if (d.data && d.data[k] != null && d.data[k] !== '') pts.push({ k, v: Number(d.data[k]), d: toISO(d.date) });
  pts.sort((a, b) => (a.d < b.d ? -1 : 1));
  const latest = {}, at = {}, hist = {};
  for (const p of pts) { if (!Number.isFinite(p.v)) continue; (hist[p.k] = hist[p.k] || []).push(p); latest[p.k] = p.v; at[p.k] = p.d; }
  return { latest, at, hist };
}

function alertsFor(patient, entries, days, today) {
  today = toISO(today || new Date());
  const { latest: L, at, hist } = latestValues(entries, days);
  const out = [];
  const add = (sev, text, patientText) => out.push({ sev, text, patientText: patientText || null });

  if (L.pas >= 180 || L.pad >= 120) add('crit', `Pressão ${L.pas}/${L.pad} em ${fmt(at.pas)}: nível de crise`, 'Sua pressão está muito alta. Procure atendimento agora: ligue 192 se tiver dor no peito, falta de ar ou alteração na fala.');
  else if (L.pas >= 140 || L.pad >= 90) add('high', `Pressão elevada: ${L.pas}/${L.pad} em ${fmt(at.pas)}`, 'Sua pressão veio acima de 14 por 9. Meça de novo em repouso e registre no diário. O médico foi avisado.');
  if (L.glicemia != null) {
    if (L.glicemia < 70) add('crit', `Glicemia baixa: ${L.glicemia} mg/dL em ${fmt(at.glicemia)}`, 'Glicemia abaixo de 70. Coma algo com açúcar agora e meça de novo em 15 minutos.');
    else if (L.glicemia >= 126) add('high', `Glicemia de jejum ${L.glicemia} mg/dL (faixa de diabetes)`, 'Sua glicemia veio alta. O médico vai revisar com você.');
    else if (L.glicemia >= 100) add('mod', `Glicemia de jejum ${L.glicemia} mg/dL (pré-diabetes)`);
  }
  if (L.hba1c >= 6.5) add('high', `HbA1c ${L.hba1c}% (faixa de diabetes)`);
  else if (L.hba1c >= 5.7) add('mod', `HbA1c ${L.hba1c}% (pré-diabetes)`);
  if (L.tg >= 500) add('high', `Triglicerídeos ${L.tg} mg/dL: risco de pancreatite`);
  if (L.ldl >= 190) add('high', `LDL ${L.ldl} mg/dL: investigar hipercolesterolemia familiar`);
  if (L.tfge != null && L.tfge < 60) add('high', `TFGe ${L.tfge}: função renal reduzida, revisar doses e proteína`);
  if (L.vitd != null && L.vitd < 20) add('mod', `Vitamina D ${L.vitd} ng/mL: deficiência`);

  const w = hist.peso || [];
  if (w.length >= 2) {
    const cur = w[w.length - 1];
    const prev = [...w].reverse().find(p => diffDays(p.d, cur.d) >= 6);
    if (prev) {
      const weeks = diffDays(prev.d, cur.d) / 7, rate = (prev.v - cur.v) / prev.v / weeks;
      if (rate > 0.015) add('mod', `Perda de peso rápida: ${(rate * 100).toFixed(1)}% por semana`, 'Você está perdendo peso mais rápido que o ideal. A nutricionista vai ajustar o plano.');
    }
  }

  const recent = days.filter(d => diffDays(d.date, today) <= 3 && d.red);
  if (recent.length) add('crit', `Sinal de alarme no diário em ${fmt(recent[0].date)}: ${(recent[0].data.sint || []).filter(s => RED.includes(s)).map(s => SINT[s]).join(', ') || 'medida crítica'}`);

  if (patient.user_id) {
    const lastDay = days.length ? days.map(d => toISO(d.date)).sort().pop() : null;
    if (!lastDay) add('mod', 'Paciente com acesso ao app, mas nunca preencheu o diário');
    else if (diffDays(lastDay, today) >= 3) add('mod', `${diffDays(lastDay, today)} dias sem preencher o diário`);
  }
  const lastEntry = entries.length ? entries.map(e => toISO(e.date)).sort().pop() : null;
  const lastAny = [lastEntry, ...days.map(d => toISO(d.date))].filter(Boolean).sort().pop();
  if (patient.status === 'ativo' && (!lastAny || diffDays(lastAny, today) >= 7)) add('mod', lastAny ? `Sem nenhum registro há ${diffDays(lastAny, today)} dias` : 'Nenhum registro desde o cadastro');

  const order = { crit: 0, high: 1, mod: 2 };
  return out.sort((a, b) => order[a.sev] - order[b.sev]);
}

const SINT = { peito: 'dor no peito', ar: 'falta de ar', desmaio: 'desmaio ou tontura forte', abdome: 'dor abdominal forte', palpit: 'palpitação', cansaco: 'cansaço', cabeca: 'dor de cabeça', ansiedade: 'ansiedade', insonia: 'insônia', dores: 'dor muscular', intestino: 'intestino irregular', fome: 'fome fora de hora' };
const RED = ['peito', 'ar', 'desmaio', 'abdome', 'palpit'];

function isRedDay(data) {
  const s = data.sint || [];
  return s.some(x => RED.includes(x)) || data.pas >= 180 || data.pad >= 120 || (data.glicemia != null && data.glicemia !== '' && Number(data.glicemia) < 70);
}

function fmt(d) { if (!d) return ''; const s = toISO(d); return s.slice(8, 10) + '/' + s.slice(5, 7); }

module.exports = { alertsFor, latestValues, isRedDay, SINT, RED, toISO, diffDays };
