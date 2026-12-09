// Vitalis · módulos profissionais: Painel 360, Clínica (médico), Nutrição, Performance (personal) e Plano terapêutico.
// Tudo é calculado no navegador a partir do prontuário único; as fichas ficam na tabela "records".
(() => {
'use strict';
const V = window.V; if (!V) return;
const { $, esc, api, toast, go, parts, modal, today, addDays, diff, fmtD, nf, ROLE, LBL, LIB, S, refreshPat, drawCharts } = V;
const FOODS = (window.VFOODS || []).map(([id, name, group, kcal, prot, carb, gord, fib, med, medG]) => ({ id, name, group, kcal, prot, carb, gord, fib, med, medG }));
const FOOD = Object.fromEntries(FOODS.map(f => [f.id, f]));
const iso = x => String(x || '').slice(0, 10);
const clone = o => JSON.parse(JSON.stringify(o || {}));
const r0 = v => Math.round(v), r1 = v => Math.round(v * 10) / 10;
const ok = v => v != null && v !== '' && Number.isFinite(Number(v));
const recs = (d, kind) => (d.records || []).filter(r => r.kind === kind);
const lastRec = (d, kind) => recs(d, kind)[0] || null;
const KROLES = { anamnese_med: ['admin', 'medico'], documento: ['admin', 'medico'], anamnese_nutri: ['admin', 'medico', 'nutri'], gasto_energetico: ['admin', 'medico', 'nutri'], suplementacao: ['admin', 'medico', 'nutri'], antropometria: ['admin', 'medico', 'nutri', 'personal'], avaliacao_fisica: ['admin', 'medico', 'personal'], periodizacao: ['admin', 'medico', 'personal'], plano_terapeutico: ['admin', 'medico', 'nutri', 'personal'] };
const can = kind => (KROLES[kind] || []).includes(S.me.role);
const STC = { ok: 'ok', mod: 'mod', high: 'high', crit: 'crit', na: '' };

// ================= cálculos =================
function base(d) {
  const p = d.patient, L = d.latest || {};
  const an = lastRec(d, 'antropometria'), am = lastRec(d, 'anamnese_med');
  const alt = Number(p.height_cm) || (an && Number(an.data.altura)) || (am && Number(am.data.altura)) || null;
  return { p, L, M: p.sex === 'M', idade: Number(p.age) || null, alt, peso: L.peso ?? null };
}
const PA = (s, dd) => {
  if (!ok(s)) return null;
  if (s >= 180 || dd >= 110) return ['HAS estágio 3', 'crit']; if (s >= 160 || dd >= 100) return ['HAS estágio 2', 'high'];
  if (s >= 140 || dd >= 90) return ['HAS estágio 1', 'high']; if (s >= 130 || dd >= 85) return ['Pré-hipertensão', 'mod'];
  if (s >= 120 || dd >= 80) return ['Normal', 'ok']; return ['Ótima', 'ok'];
};
const IMCc = v => (v < 18.5 ? ['Baixo peso', 'mod'] : v < 25 ? ['Eutrofia', 'ok'] : v < 30 ? ['Sobrepeso', 'mod'] : v < 35 ? ['Obesidade I', 'high'] : v < 40 ? ['Obesidade II', 'high'] : ['Obesidade III', 'crit']);
function cardio(d) {
  const { L, M, alt } = base(d), out = [];
  const imc = ok(L.peso) && alt ? L.peso / (alt / 100) ** 2 : null;
  if (imc) { const c = IMCc(imc); out.push({ k: 'IMC', v: nf(imc), u: 'kg/m²', ref: '18,5–24,9', st: c[1], note: c[0] }); }
  if (ok(L.cintura) && alt) { const v = L.cintura / alt; out.push({ k: 'Cintura/estatura', v: nf(v, 2), u: '', ref: '< 0,50', st: v < 0.5 ? 'ok' : v < 0.6 ? 'mod' : 'high', note: v < 0.5 ? 'Sem risco aumentado' : 'Adiposidade central' }); }
  if (ok(L.cintura) && ok(L.quadril)) { const v = L.cintura / L.quadril, lim = M ? 0.9 : 0.85; out.push({ k: 'Cintura/quadril', v: nf(v, 2), u: '', ref: `< ${nf(lim, 2)}`, st: v < lim ? 'ok' : 'mod', note: v < lim ? 'Adequado' : 'Risco aumentado' }); }
  const pa = PA(L.pas, L.pad || 0); if (pa) out.push({ k: 'Pressão arterial', v: `${L.pas}/${L.pad ?? '–'}`, u: 'mmHg', ref: '< 130/85', st: pa[1], note: pa[0] + ' (SBC)' });
  const homa = ok(L.homa) ? L.homa : ok(L.glicemia) && ok(L.insulina) ? L.glicemia * L.insulina / 405 : null;
  if (homa != null) out.push({ k: 'HOMA-IR', v: nf(homa, 2), u: '', ref: '< 2,7', st: homa < 2.7 ? 'ok' : homa < 4 ? 'mod' : 'high', note: homa < 2.7 ? 'Sensível à insulina' : 'Resistência à insulina' });
  if (ok(L.tg) && ok(L.glicemia)) { const v = Math.log(L.tg * L.glicemia / 2); out.push({ k: 'Índice TyG', v: nf(v, 2), u: '', ref: '< 8,5*', st: v < 8.5 ? 'ok' : v < 9 ? 'mod' : 'high', note: 'Marcador de resistência à insulina' }); }
  if (ok(L.tg) && ok(L.hdl)) { const v = L.tg / L.hdl; out.push({ k: 'TG/HDL', v: nf(v, 1), u: '', ref: '< 3,0', st: v < 3 ? 'ok' : v < 4 ? 'mod' : 'high', note: 'Perfil aterogênico' }); }
  if (ok(L.ct) && ok(L.hdl)) { const v = L.ct - L.hdl; out.push({ k: 'Colesterol não-HDL', v: nf(v, 0), u: 'mg/dL', ref: '< 130', st: v < 130 ? 'ok' : v < 160 ? 'mod' : 'high', note: 'Meta conforme risco' }); }
  if (ok(L.hba1c)) out.push({ k: 'HbA1c', v: nf(L.hba1c), u: '%', ref: '< 5,7', st: L.hba1c < 5.7 ? 'ok' : L.hba1c < 6.5 ? 'mod' : 'high', note: L.hba1c < 5.7 ? 'Normal' : L.hba1c < 6.5 ? 'Pré-diabetes' : 'Faixa de diabetes' });
  // Síndrome metabólica: critérios harmonizados (cintura IDF para sul-americanos).
  const sm = [['Cintura', ok(L.cintura) ? L.cintura >= (M ? 90 : 80) : null], ['Triglicerídeos ≥ 150', ok(L.tg) ? L.tg >= 150 : null], ['HDL baixo', ok(L.hdl) ? L.hdl < (M ? 40 : 50) : null], ['PA ≥ 130/85', ok(L.pas) ? L.pas >= 130 || (L.pad || 0) >= 85 : null], ['Glicemia ≥ 100', ok(L.glicemia) ? L.glicemia >= 100 : null]];
  return { tiles: out, sm, smN: sm.filter(x => x[1]).length, smKnown: sm.filter(x => x[1] != null).length };
}
function comp(d) {
  const { L, alt } = base(d), out = [];
  if (ok(L.gordura)) out.push({ k: '% gordura', v: nf(L.gordura), u: '%', st: '' });
  if (ok(L.massaMagra)) out.push({ k: 'Massa magra', v: nf(L.massaMagra), u: 'kg', st: '' });
  if (ok(L.peso) && ok(L.gordura)) out.push({ k: 'Massa gorda', v: nf(L.peso * L.gordura / 100), u: 'kg', st: '' });
  if (ok(L.massaMagra) && alt) { const v = L.massaMagra / (alt / 100) ** 2; out.push({ k: 'FFMI', v: nf(v), u: 'kg/m²', st: '', note: 'Índice de massa livre de gordura' }); }
  return out;
}
// Carga interna (sRPE = PSE × minutos): aguda 7 d, crônica 28 d, ACWR, monotonia e prontidão.
function load(d) {
  const t = today(), byDay = {};
  for (const x of d.days || []) { const v = x.data || {}; if (['feito', 'parcial'].includes(v.treino) && ok(v.pse) && ok(v.min)) byDay[iso(x.date)] = v.pse * v.min; }
  for (const s of d.sessions || []) if (ok(s.pse) && ok(s.minutes)) byDay[iso(s.date)] = Math.max(byDay[iso(s.date)] || 0, s.pse * s.minutes);
  const daily = Array.from({ length: 56 }, (_, i) => byDay[addDays(t, i - 55)] || 0);
  const sum = a => a.reduce((x, y) => x + y, 0);
  const acute = sum(daily.slice(-7)), chronic = sum(daily.slice(-28)) / 4;
  const acwr = chronic > 0 ? acute / chronic : null;
  const w7 = daily.slice(-7), mean = acute / 7, sd = Math.sqrt(sum(w7.map(x => (x - mean) ** 2)) / 7);
  const mono = sd > 0 ? mean / sd : null;
  const weeks = Array.from({ length: 8 }, (_, i) => sum(daily.slice(i * 7, i * 7 + 7)));
  const last7 = (d.days || []).filter(x => diff(iso(x.date), t) < 7).map(x => x.data || {});
  const avg = k => { const v = last7.map(x => Number(x[k])).filter(Number.isFinite); return v.length ? sum(v) / v.length : null; };
  const sono = avg('sono'), sonoQ = avg('sonoQ'), en = avg('energia'), hu = avg('humor');
  const parts_ = [[sono != null ? Math.min(1, sono / 7.5) : null, 0.3], [sonoQ != null ? sonoQ / 5 : null, 0.25], [en != null ? en / 5 : null, 0.3], [hu != null ? hu / 5 : null, 0.15]].filter(x => x[0] != null);
  const ready = parts_.length ? Math.round(100 * sum(parts_.map(x => x[0] * x[1])) / sum(parts_.map(x => x[1]))) : null;
  const sessions7 = daily.slice(-7).filter(Boolean).length;
  const zone = acwr == null ? ['Sem dados', ''] : acwr < 0.8 ? ['Subcarga', 'mod'] : acwr <= 1.3 ? ['Zona ideal', 'ok'] : acwr <= 1.5 ? ['Atenção', 'mod'] : ['Risco de lesão', 'high'];
  return { acute, chronic, acwr, mono, strain: mono ? acute * mono : null, weeks, ready, sono, sonoQ, en, hu, zone, sessions7 };
}
function adherence(d) {
  const t = today(), last = (d.days || []).filter(x => diff(iso(x.date), t) < 14);
  const dieta = { plano: 0, parcial: 0, fora: 0 }; let treinos = 0;
  for (const x of last) { const v = x.data || {}; if (dieta[v.dieta] != null) dieta[v.dieta]++; if (v.treino === 'feito') treinos++; }
  return { checkins: last.length, dieta, treinos, pct: Math.round(last.length / 14 * 100) };
}
// Equações de gasto energético (kcal/dia).
const EQ = {
  mifflin: { l: 'Mifflin-St Jeor', f: x => 10 * x.peso + 6.25 * x.altura - 5 * x.idade + (x.sexo === 'M' ? 5 : -161) },
  harris: { l: 'Harris-Benedict (revisada)', f: x => (x.sexo === 'M' ? 88.362 + 13.397 * x.peso + 4.799 * x.altura - 5.677 * x.idade : 447.593 + 9.247 * x.peso + 3.098 * x.altura - 4.33 * x.idade) },
  fao: { l: 'FAO/OMS (Schofield)', f: x => { const W = x.peso, a = x.idade, M = x.sexo === 'M'; if (a < 18) return M ? 17.686 * W + 658.2 : 13.384 * W + 692.6; if (a < 30) return M ? 15.057 * W + 692.2 : 14.818 * W + 486.6; if (a < 60) return M ? 11.472 * W + 873.1 : 8.126 * W + 845.6; return M ? 11.711 * W + 587.7 : 9.082 * W + 658.5; } },
  cunningham: { l: 'Cunningham (massa magra)', mm: 1, f: x => 500 + 22 * x.mm },
  katch: { l: 'Katch-McArdle (massa magra)', mm: 1, f: x => 370 + 21.6 * x.mm },
  tinsley: { l: 'Tinsley (peso, atletas)', f: x => 24.8 * x.peso + 10 },
  tinsleyMM: { l: 'Tinsley (massa magra, atletas)', mm: 1, f: x => 25.9 * x.mm + 284 }
};
const FA = [['1.2', 'Sedentário (1,2)'], ['1.375', 'Leve: 1–3x/semana (1,375)'], ['1.55', 'Moderado: 3–5x/semana (1,55)'], ['1.725', 'Intenso: 6–7x/semana (1,725)'], ['1.9', 'Muito intenso / 2 treinos (1,9)']];
// Densidade corporal → % gordura (Siri).
const siri = D => 495 / D - 450;
const DW = { M: [[19, 1.162, 0.063], [29, 1.1631, 0.0632], [39, 1.1422, 0.0544], [49, 1.162, 0.07], [200, 1.1715, 0.0779]], F: [[19, 1.1549, 0.0678], [29, 1.1599, 0.0717], [39, 1.1423, 0.0632], [49, 1.1333, 0.0612], [200, 1.1339, 0.0645]] };
function bodyFat(x, sexo, idade) {
  const n = k => Number(x[k]), has = ks => ks.every(k => ok(x[k]));
  const M = sexo === 'M';
  switch (x.protocolo) {
    case 'pollock3': { const ks = M ? ['pe', 'ab', 'cx'] : ['tr', 'si', 'cx']; if (!has(ks)) return { need: ks }; const S_ = ks.reduce((a, k) => a + n(k), 0);
      const D = M ? 1.10938 - 0.0008267 * S_ + 0.0000016 * S_ * S_ - 0.0002574 * idade : 1.0994921 - 0.0009929 * S_ + 0.0000023 * S_ * S_ - 0.0001392 * idade; return { g: siri(D), sum: S_, D }; }
    case 'pollock7': { const ks = ['pe', 'ax', 'tr', 'se', 'ab', 'si', 'cx']; if (!has(ks)) return { need: ks }; const S_ = ks.reduce((a, k) => a + n(k), 0);
      const D = M ? 1.112 - 0.00043499 * S_ + 0.00000055 * S_ * S_ - 0.00028826 * idade : 1.097 - 0.00046971 * S_ + 0.00000056 * S_ * S_ - 0.00012828 * idade; return { g: siri(D), sum: S_, D }; }
    case 'durnin': { const ks = ['bi', 'tr', 'se', 'si']; if (!has(ks)) return { need: ks }; const S_ = ks.reduce((a, k) => a + n(k), 0); const c = DW[M ? 'M' : 'F'].find(r => idade <= r[0]); const D = c[1] - c[2] * Math.log10(S_); return { g: siri(D), sum: S_, D }; }
    case 'faulkner': { const ks = ['tr', 'se', 'si', 'ab']; if (!has(ks)) return { need: ks }; const S_ = ks.reduce((a, k) => a + n(k), 0); return { g: 0.153 * S_ + 5.783, sum: S_ }; }
    case 'bio': return ok(x.bio_g) ? { g: n('bio_g') } : { need: ['bio_g'] };
    default: return {};
  }
}
const DOBRA = { pe: 'Peitoral', ax: 'Axilar média', tr: 'Tríceps', se: 'Subescapular', ab: 'Abdominal', si: 'Supra-ilíaca', cx: 'Coxa', bi: 'Bíceps', bio_g: '% gordura (bioimpedância)' };
const e1rm = (carga, reps) => (ok(carga) && ok(reps) && reps > 0 && reps < 37 ? { brzycki: carga * 36 / (37 - reps), epley: carga * (1 + reps / 30) } : null);
const groupOf = name => { const f = LIB.find(x => x[0] === name); return f ? f[1] : 'Outros'; };

// ================= gráficos simples (SVG estático) =================
function bars(vals, labels, o = {}) {
  const W = 320, H = 130, m = { l: 6, r: 6, t: 14, b: 22 }, max = Math.max(1, ...vals, o.ref || 0) * 1.1, bw = (W - m.l - m.r) / vals.length;
  const y = v => m.t + (H - m.t - m.b) * (1 - v / max);
  return `<svg class="svgc" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Gráfico')}">${o.ref ? `<line x1="${m.l}" x2="${W - m.r}" y1="${y(o.ref)}" y2="${y(o.ref)}" stroke="#d4a900" stroke-dasharray="4 3"/>` : ''}${vals.map((v, i) => `<rect x="${m.l + i * bw + bw * 0.18}" y="${y(v)}" width="${bw * 0.64}" height="${Math.max(0, H - m.b - y(v))}" rx="3" fill="${i === vals.length - 1 && !o.flat ? '#111' : (o.warn && o.warn(v) ? '#e07a00' : '#FFD400')}"/>${v ? `<text x="${m.l + i * bw + bw / 2}" y="${y(v) - 3}" text-anchor="middle" font-size="9" fill="#555">${nf(v, 0)}</text>` : ''}<text x="${m.l + i * bw + bw / 2}" y="${H - 7}" text-anchor="middle" font-size="9.5" fill="#666">${esc(labels[i] || '')}</text>`).join('')}</svg>`;
}
function spark(pts) {
  if (!pts || pts.length < 2) return '';
  const W = 120, H = 34, vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), rg = hi - lo || 1;
  const x = i => 2 + (W - 4) * i / (pts.length - 1), y = v => 3 + (H - 6) * (1 - (v - lo) / rg);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')}" fill="none" stroke="#111" stroke-width="2"/><circle cx="${x(pts.length - 1)}" cy="${y(pts[pts.length - 1].v)}" r="3" fill="#FFD400" stroke="#111"/></svg>`;
}
const tile = t => `<div class="mt ${STC[t.st] || ''}"><span class="mk">${esc(t.k)}</span><b>${esc(t.v)}<small> ${esc(t.u || '')}</small></b>${t.note ? `<span class="mn">${esc(t.note)}</span>` : ''}${t.ref ? `<span class="mr">Ref. ${esc(t.ref)}</span>` : ''}${t.sp || ''}</div>`;
const meter = (v, max, lbl, tgt) => `<div class="meter"><div class="ml"><span>${esc(lbl)}</span><b>${nf(v, 0)}${tgt != null ? ` / ${nf(tgt, 0)}` : ''}</b></div><div class="mb"><i style="width:${Math.min(100, max ? v / max * 100 : 0).toFixed(1)}%"></i></div></div>`;
const delta = (a, b, u, d_ = 1) => (ok(a) && ok(b) ? `<span class="dl ${b - a < 0 ? 'neg' : b - a > 0 ? 'pos' : ''}">${b - a > 0 ? '+' : ''}${nf(b - a, d_)}${u ? ' ' + u : ''}</span>` : '');

// ================= motor de fichas =================
// Campo: {k, l, t: text|area|num|date|sel|yn|multi|rows, o: opções, u: unidade, c: colunas (rows)}
function opt(o) { return Array.isArray(o) ? o : [o, o]; }
function cellHTML(c, v) {
  if (c.t === 'sel') return `<select data-c="${c.k}" aria-label="${esc(c.l)}">${['', ...c.o].map(x => { const [val, lb] = opt(x); return `<option value="${esc(val)}" ${String(v ?? '') === String(val) ? 'selected' : ''}>${esc(lb || '—')}</option>`; }).join('')}</select>`;
  return `<input data-c="${c.k}" ${c.t === 'num' ? 'data-t="num" type="number" step="any" inputmode="decimal"' : c.t === 'date' ? 'type="date"' : 'maxlength="200"'} aria-label="${esc(c.l)}" value="${esc(v ?? '')}" ${c.list ? `list="${c.list}"` : ''}>`;
}
const rowHTML = (f, r = {}) => `<tr>${f.c.map(c => `<td>${cellHTML(c, r[c.k])}</td>`).join('')}<td><button type="button" class="x" data-rmrow aria-label="Remover linha">×</button></td></tr>`;
function fieldHTML(f, v) {
  const id = 'fk_' + f.k, lab = esc(f.l) + (f.u ? ` <span class="u">(${esc(f.u)})</span>` : '');
  switch (f.t) {
    case 'area': return `<label class="f wide" for="${id}">${lab}<textarea id="${id}" data-k="${f.k}" maxlength="4000" rows="${f.r || 3}" placeholder="${esc(f.ph || '')}">${esc(v ?? '')}</textarea></label>`;
    case 'num': return `<label class="f" for="${id}">${lab}<input id="${id}" data-k="${f.k}" data-t="num" type="number" step="any" inputmode="decimal" value="${esc(v ?? '')}"></label>`;
    case 'date': return `<label class="f" for="${id}">${lab}<input id="${id}" data-k="${f.k}" type="date" value="${esc(v ?? '')}"></label>`;
    case 'sel': case 'yn': { const o = f.t === 'yn' ? [['nao', 'Não'], ['sim', 'Sim']] : f.o; return `<label class="f ${f.wide ? 'wide' : ''}" for="${id}">${lab}<select id="${id}" data-k="${f.k}">${['', ...o].map(x => { const [val, lb] = opt(x); return `<option value="${esc(val)}" ${String(v ?? '') === String(val) ? 'selected' : ''}>${esc(lb || 'Selecione…')}</option>`; }).join('')}</select></label>`; }
    case 'multi': return `<fieldset class="f wide chips" data-k="${f.k}" data-t="multi"><legend>${lab}</legend>${f.o.map(o => `<label class="chk"><input type="checkbox" value="${esc(o)}" ${(v || []).includes(o) ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</fieldset>`;
    case 'rows': return `<div class="f wide" data-k="${f.k}" data-t="rows"><span>${lab}</span><div class="scroll"><table class="rt"><thead><tr>${f.c.map(c => `<th>${esc(c.l)}</th>`).join('')}<th></th></tr></thead><tbody>${(v && v.length ? v : [{}]).map(r => rowHTML(f, r)).join('')}</tbody></table></div><button type="button" class="btn ghost sm" data-addrow="${f.k}">+ Adicionar linha</button></div>`;
    default: return `<label class="f ${f.wide ? 'wide' : ''}" for="${id}">${lab}<input id="${id}" data-k="${f.k}" maxlength="300" value="${esc(v ?? '')}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''}></label>`;
  }
}
function readFicha(root) {
  const out = {};
  root.querySelectorAll('[data-k]').forEach(el => {
    const k = el.dataset.k, t = el.dataset.t;
    if (t === 'multi') out[k] = [...el.querySelectorAll('input:checked')].map(i => i.value);
    else if (t === 'rows') out[k] = [...el.querySelectorAll('tbody tr')].map(tr => { const r = {}; tr.querySelectorAll('[data-c]').forEach(i => { r[i.dataset.c] = i.dataset.t === 'num' ? (i.value === '' ? null : Number(i.value)) : i.value.trim(); }); return r; }).filter(r => Object.values(r).some(x => x !== '' && x != null));
    else if (t === 'num') out[k] = el.value === '' ? null : Number(el.value);
    else out[k] = el.value.trim();
  });
  return out;
}
const showV = (f, v) => {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (f.t === 'yn') return v === 'sim' ? 'Sim' : 'Não';
  if (f.t === 'sel') { const o = (f.o || []).map(opt).find(x => String(x[0]) === String(v)); return o ? o[1] : v; }
  if (f.t === 'multi') return v.join(', ');
  if (f.t === 'date') return fmtD(v) + '/' + String(v).slice(0, 4);
  if (f.t === 'num') return /^0/.test(f.u || '') ? `${nf(v, 2)} (escala ${f.u})` : nf(v, 2) + (f.u ? ' ' + f.u : '');
  return v;
};
function fichaRead(schema, data) {
  return schema.map(sec => {
    const items = sec.f.map(f => {
      const v = data[f.k];
      if (f.t === 'rows') return v && v.length ? `<div class="rd wide"><dt>${esc(f.l)}</dt><dd><div class="scroll"><table class="rt ro"><thead><tr>${f.c.map(c => `<th>${esc(c.l)}</th>`).join('')}</tr></thead><tbody>${v.map(r => `<tr>${f.c.map(c => `<td>${esc(showV(c, r[c.k]) ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></dd></div>` : '';
      const s = showV(f, v); return s == null ? '' : `<div class="rd ${f.t === 'area' || f.t === 'multi' ? 'wide' : ''}"><dt>${esc(f.l)}</dt><dd>${esc(s)}</dd></div>`;
    }).join('');
    return items ? `<section class="rsec"><h4>${esc(sec.t)}</h4><dl>${items}</dl></section>` : '';
  }).join('') || '<p class="muted">Ficha sem conteúdo.</p>';
}

// ================= definições das fichas =================
const DISEASES = ['Hipertensão', 'Diabetes tipo 2', 'Pré-diabetes', 'Dislipidemia', 'Hipotireoidismo', 'Esteatose hepática', 'SOP', 'Apneia do sono', 'Ansiedade/depressão', 'Doença cardíaca', 'Asma', 'Cirurgia bariátrica', 'Gota', 'Doença renal'];
const PARQ = ['Algum médico já disse que você tem problema no coração ou pressão alta?', 'Sente dor no peito em repouso, no dia a dia ou ao se exercitar?', 'Perdeu o equilíbrio por tontura ou perdeu a consciência nos últimos 12 meses?', 'Tem outra doença crônica diagnosticada (além de coração ou pressão)?', 'Usa remédio para alguma doença crônica?', 'Tem problema em osso, articulação ou músculo que piora com atividade física?', 'Algum médico disse que você só deve se exercitar com supervisão médica?'];
const LIBER = [['liberado', 'Liberado sem restrições'], ['restricoes', 'Liberado com restrições'], ['exames', 'Aguardando exames'], ['nao', 'Não liberado']];
const PKG_L = { metabolico: 'Metabólico (glicemia, insulina, HbA1c)', lipidico: 'Perfil lipídico', tireoide: 'Tireoide', hepatico: 'Função hepática', renal: 'Função renal', hormonal_m: 'Hormonal masculino', hormonal_f: 'Hormonal feminino', esportivo: 'Esportivo (CK, ferritina, hemograma)', vitaminas: 'Vitaminas e minerais' };
const PKG = { metabolico: ['Glicemia de jejum', 'Insulina de jejum', 'Hemoglobina glicada (HbA1c)'], lipidico: ['Colesterol total e frações', 'Triglicerídeos', 'Apolipoproteína B', 'Lipoproteína(a)'], tireoide: ['TSH', 'T4 livre', 'Anti-TPO'], hepatico: ['TGO (AST)', 'TGP (ALT)', 'Gama-GT', 'Fosfatase alcalina'], renal: ['Creatinina com TFGe', 'Ureia', 'Ácido úrico', 'Urina tipo 1', 'Relação albumina/creatinina urinária'], hormonal_m: ['Testosterona total', 'Testosterona livre calculada', 'SHBG', 'Estradiol', 'LH', 'FSH', 'Prolactina', 'PSA (se > 45 anos)'], hormonal_f: ['FSH', 'LH', 'Estradiol', 'Progesterona (fase lútea)', 'Prolactina', 'Testosterona total', 'SHBG'], esportivo: ['Hemograma completo', 'Ferritina', 'Ferro sérico e saturação de transferrina', 'CK (creatinofosfoquinase)', 'PCR ultrassensível', 'Magnésio'], vitaminas: ['25-OH vitamina D', 'Vitamina B12', 'Ácido fólico', 'Zinco'] };
const FORMS = {
  anamnese_med: {
    title: 'Anamnese médica e esportiva', newLbl: 'Nova consulta (copia a última)',
    schema: [
      { t: 'Queixa e objetivo', f: [{ k: 'queixa', l: 'Queixa principal', t: 'area', r: 2 }, { k: 'hda', l: 'História da doença atual', t: 'area' }, { k: 'objetivo', l: 'Objetivo do paciente', t: 'sel', o: ['Emagrecimento', 'Ganho de massa', 'Recomposição corporal', 'Controle metabólico', 'Performance esportiva', 'Longevidade'] }] },
      { t: 'Antecedentes', f: [{ k: 'ap', l: 'Antecedentes pessoais', t: 'multi', o: DISEASES }, { k: 'ap_out', l: 'Outros, cirurgias e internações', t: 'area', r: 2 }, { k: 'af', l: 'Antecedentes familiares (1º grau)', t: 'multi', o: ['Infarto/AVC antes dos 55 (H) ou 65 (M)', 'Morte súbita antes dos 50', 'Diabetes', 'Hipertensão', 'Obesidade', 'Câncer', 'Dislipidemia familiar'] }, { k: 'meds', l: 'Medicações em uso', t: 'area', r: 2 }, { k: 'alergias', l: 'Alergias', wide: 1 }] },
      { t: 'Hábitos de vida', f: [{ k: 'tabaco', l: 'Tabagismo', t: 'sel', o: ['Nunca fumou', 'Ex-tabagista', 'Fumante', 'Vape/narguilé'] }, { k: 'alcool', l: 'Álcool', u: 'doses/semana', t: 'num' }, { k: 'sono_h', l: 'Sono', u: 'h/noite', t: 'num' }, { k: 'sono_q', l: 'Qualidade do sono', t: 'sel', o: ['Boa', 'Regular', 'Ruim', 'Ronco/apneia suspeita'] }, { k: 'estresse', l: 'Estresse', u: '0–10', t: 'num' }, { k: 'sentado', l: 'Tempo sentado', u: 'h/dia', t: 'num' }] },
      { t: 'Histórico esportivo', f: [{ k: 'modalidade', l: 'Modalidades praticadas' }, { k: 'nivel', l: 'Nível', t: 'sel', o: ['Sedentário', 'Iniciante (< 6 meses)', 'Intermediário', 'Avançado', 'Atleta competitivo'] }, { k: 'freq', l: 'Frequência', u: 'x/semana', t: 'num' }, { k: 'min_sem', l: 'Volume', u: 'min/semana', t: 'num' }, { k: 'lesoes', l: 'Lesões prévias e cirurgias ortopédicas', t: 'area', r: 2 }, { k: 'dor', l: 'Dor atual (EVA)', u: '0–10', t: 'num' }, { k: 'dor_local', l: 'Local da dor' }] },
      { t: 'Triagem pré-participação (PAR-Q)', f: PARQ.map((q, i) => ({ k: 'parq' + (i + 1), l: q, t: 'yn', wide: 1 })) },
      { t: 'Revisão de sistemas', f: [{ k: 'rs', l: 'Sintomas presentes', t: 'multi', o: ['Cansaço fora do comum', 'Falta de ar aos esforços', 'Palpitação', 'Inchaço nas pernas', 'Refluxo/azia', 'Intestino preso', 'Muita sede/urina', 'Queda de cabelo', 'Ciclo menstrual irregular', 'Libido baixa', 'Dor articular', 'Compulsão alimentar'] }] },
      { t: 'Exame físico', f: [{ k: 'peso', l: 'Peso', u: 'kg', t: 'num' }, { k: 'altura', l: 'Altura', u: 'cm', t: 'num' }, { k: 'cintura', l: 'Cintura', u: 'cm', t: 'num' }, { k: 'quadril', l: 'Quadril', u: 'cm', t: 'num' }, { k: 'pas', l: 'PA sistólica', u: 'mmHg', t: 'num' }, { k: 'pad', l: 'PA diastólica', u: 'mmHg', t: 'num' }, { k: 'fc', l: 'FC repouso', u: 'bpm', t: 'num' }, { k: 'spo2', l: 'SpO2', u: '%', t: 'num' }, { k: 'ef', l: 'Achados do exame (ausculta, pele, tireoide, edema…)', t: 'area', r: 2 }] },
      { t: 'Avaliação e conduta', f: [{ k: 'hd', l: 'Hipóteses diagnósticas / CID-10', t: 'area', r: 2, ph: 'Ex.: E66.0 Obesidade; R73.0 Glicemia de jejum alterada' }, { k: 'conduta', l: 'Conduta', t: 'area' }, { k: 'liberacao', l: 'Liberação para exercício', t: 'sel', o: LIBER }, { k: 'restr', l: 'Restrições para o treino (o personal vê em destaque)', wide: 1 }, { k: 'fcmax', l: 'FC máxima de treino definida', u: 'bpm', t: 'num' }, { k: 'retorno', l: 'Retorno em', t: 'date' }] }
    ],
    vals: x => ({ peso: x.peso, cintura: x.cintura, quadril: x.quadril, pas: x.pas, pad: x.pad, fc: x.fc }),
    compute(x, d) {
      const yes = PARQ.map((_, i) => x['parq' + (i + 1)]).filter(v => v === 'sim').length;
      const out = [];
      out.push(`<div class="cb ${yes ? 'high' : 'ok'}"><b>PAR-Q: ${yes ? yes + ' resposta(s) "sim"' : 'nenhum "sim"'}</b><span>${yes ? 'Avaliação médica antes de liberar intensidade moderada a alta.' : 'Apto a iniciar exercício progressivo.'}</span></div>`);
      if (ok(x.peso) && ok(x.altura)) { const imc = x.peso / (x.altura / 100) ** 2; out.push(`<div class="cb ${IMCc(imc)[1]}"><b>IMC ${nf(imc)}</b><span>${IMCc(imc)[0]}</span></div>`); }
      const pa = PA(x.pas, x.pad || 0); if (pa) out.push(`<div class="cb ${pa[1]}"><b>PA ${x.pas}/${x.pad ?? '–'}</b><span>${pa[0]}</span></div>`);
      if (d.patient.age) out.push(`<div class="cb"><b>FC máx. estimada ${r0(208 - 0.7 * d.patient.age)} bpm</b><span>Tanaka: 208 − 0,7 × idade</span></div>`);
      const af = (x.af || []).filter(a => /Infarto|súbita/.test(a)).length; if (af) out.push('<div class="cb high"><b>História familiar cardiovascular</b><span>Considere ECG e teste ergométrico antes de alta intensidade.</span></div>');
      return `<div class="cbs">${out.join('')}</div>`;
    }
  },
  anamnese_nutri: {
    title: 'Anamnese nutricional', newLbl: 'Nova anamnese (copia a última)',
    schema: [
      { t: 'Rotina', f: [{ k: 'acorda', l: 'Acorda às' }, { k: 'dorme', l: 'Dorme às' }, { k: 'trabalho', l: 'Rotina de trabalho/estudo', wide: 1 }, { k: 'treino_h', l: 'Horário do treino' }, { k: 'fora', l: 'Refeições fora de casa', u: 'por semana', t: 'num' }, { k: 'cozinha', l: 'Quem prepara as refeições' }] },
      { t: 'Padrão alimentar', f: [{ k: 'padrao', l: 'Padrão', t: 'sel', o: ['Onívoro', 'Flexitariano', 'Ovolactovegetariano', 'Vegano', 'Low carb', 'Cetogênico', 'Jejum intermitente'] }, { k: 'refeicoes', l: 'Refeições por dia', t: 'num' }, { k: 'agua', l: 'Água', u: 'L/dia', t: 'num' }, { k: 'alcool', l: 'Álcool (tipo e frequência)' }, { k: 'prefere', l: 'Preferências', t: 'area', r: 2 }, { k: 'aversao', l: 'Aversões', t: 'area', r: 2 }] },
      { t: 'Restrições', f: [{ k: 'intol', l: 'Alergias e intolerâncias', t: 'multi', o: ['Lactose', 'Glúten / doença celíaca', 'Proteína do leite (APLV)', 'Ovo', 'Amendoim', 'Oleaginosas', 'Frutos do mar', 'Soja', 'FODMAPs'] }, { k: 'intol_out', l: 'Outras restrições (religiosas, éticas)', wide: 1 }] },
      { t: 'Saúde digestiva e comportamento', f: [{ k: 'bristol', l: 'Fezes (escala de Bristol)', t: 'sel', o: [['1', '1 · Bolinhas duras'], ['2', '2 · Salsicha empelotada'], ['3', '3 · Salsicha rachada'], ['4', '4 · Lisa e macia (ideal)'], ['5', '5 · Pedaços macios'], ['6', '6 · Pastosa'], ['7', '7 · Líquida']] }, { k: 'evac', l: 'Evacuações', u: 'por semana', t: 'num' }, { k: 'gi', l: 'Sintomas', t: 'multi', o: ['Distensão', 'Gases', 'Azia/refluxo', 'Náusea', 'Constipação', 'Diarreia'] }, { k: 'comp', l: 'Comportamento', t: 'multi', o: ['Come rápido', 'Come com telas', 'Fome emocional', 'Compulsão', 'Belisca ao longo do dia', 'Pula refeições', 'Fome noturna', 'Vontade de doce'] }, { k: 'fome', l: 'Fome ao longo do dia', u: '0–10', t: 'num' }] },
      { t: 'Histórico', f: [{ k: 'dietas', l: 'Dietas anteriores e resultado', t: 'area', r: 2 }, { k: 'peso_max', l: 'Maior peso', u: 'kg', t: 'num' }, { k: 'peso_min', l: 'Menor peso adulto', u: 'kg', t: 'num' }, { k: 'supl', l: 'Suplementos em uso', wide: 1 }] },
      { t: 'Recordatório de 24 horas', f: [{ k: 'r24', l: 'Refeições de ontem', t: 'rows', c: [{ k: 'hora', l: 'Hora' }, { k: 'ref', l: 'Refeição' }, { k: 'alim', l: 'Alimentos e quantidades' }] }] },
      { t: 'Diagnóstico nutricional', f: [{ k: 'dx', l: 'Diagnóstico e metas', t: 'area' }] }
    ]
  },
  gasto_energetico: {
    title: 'Gasto energético e metas de macros', newLbl: 'Novo cálculo',
    schema: [
      { t: 'Dados', f: [{ k: 'peso', l: 'Peso', u: 'kg', t: 'num' }, { k: 'altura', l: 'Altura', u: 'cm', t: 'num' }, { k: 'idade', l: 'Idade', t: 'num' }, { k: 'sexo', l: 'Sexo', t: 'sel', o: [['F', 'Feminino'], ['M', 'Masculino']] }, { k: 'mm', l: 'Massa magra', u: 'kg', t: 'num' }] },
      { t: 'Equação e atividade', f: [{ k: 'eq', l: 'Equação usada', t: 'sel', o: Object.entries(EQ).map(([k, v]) => [k, v.l]) }, { k: 'fa', l: 'Fator de atividade', t: 'sel', o: FA }, { k: 'ex', l: 'Gasto do treino somado', u: 'kcal/dia', t: 'num' }, { k: 'ajuste', l: 'Ajuste (déficit −, superávit +)', u: 'kcal', t: 'num' }] },
      { t: 'Macronutrientes', f: [{ k: 'protkg', l: 'Proteína', u: 'g/kg', t: 'num' }, { k: 'gordkg', l: 'Gordura', u: 'g/kg', t: 'num' }, { k: 'obs', l: 'Observações', t: 'area', r: 2 }] }
    ],
    defaults(d, last) {
      const b = base(d), x = last ? clone(last.data) : { eq: 'mifflin', fa: '1.375', ajuste: -400, protkg: 1.8, gordkg: 0.8 };
      Object.assign(x, { peso: b.peso ?? x.peso, altura: b.alt ?? x.altura, idade: b.idade ?? x.idade, sexo: b.p.sex || x.sexo || 'F' });
      if (ok(b.L.massaMagra)) x.mm = b.L.massaMagra;
      if (x.ex == null) x.ex = exerciseKcal(d) ?? 0;
      return x;
    },
    compute(x, d) { const c = calcGET(x); if (!c) return '<p class="muted">Preencha peso, altura, idade e sexo.</p>';
      const sug = exerciseKcal(d);
      return `<div class="scroll"><table class="rt ro"><thead><tr><th>Equação</th><th>TMB (kcal)</th></tr></thead><tbody>${c.all.map(r => `<tr class="${r.k === x.eq ? 'sel' : ''}"><td>${esc(r.l)}${r.k === x.eq ? ' <span class="tag gold">usada</span>' : ''}</td><td>${r.v == null ? '<span class="muted">informe massa magra</span>' : nf(r.v, 0)}</td></tr>`).join('')}</tbody></table></div>
        <div class="cbs"><div class="cb"><b>TMB ${nf(c.tmb, 0)} kcal</b><span>${esc(EQ[x.eq] ? EQ[x.eq].l : '')}</span></div><div class="cb"><b>GET ${nf(c.get, 0)} kcal</b><span>TMB × ${x.fa} + treino ${nf(x.ex || 0, 0)}</span></div><div class="cb ok"><b>VET ${nf(c.vet, 0)} kcal</b><span>Ajuste ${x.ajuste > 0 ? '+' : ''}${nf(x.ajuste || 0, 0)} kcal</span></div></div>
        <div class="cbs"><div class="cb"><b>Proteína ${nf(c.prot, 0)} g</b><span>${nf(c.pProt, 0)}% · ${nf(x.protkg)} g/kg</span></div><div class="cb"><b>Carboidrato ${nf(c.carb, 0)} g</b><span>${nf(c.pCarb, 0)}% · ${nf(c.carb / x.peso)} g/kg</span></div><div class="cb"><b>Gordura ${nf(c.gord, 0)} g</b><span>${nf(c.pGord, 0)}% · ${nf(x.gordkg)} g/kg</span></div></div>
        ${c.carb < 0 ? '<p class="err">Proteína e gordura passam do VET: reduza os g/kg ou o déficit.</p>' : ''}
        ${sug != null ? `<p class="muted" style="font-size:13px">Integração com o treino: o personal registrou em média <b>${nf(sug, 0)} kcal/dia</b> de exercício nas últimas 4 semanas (PSE × minutos × peso).</p>` : ''}`; }
  },
  antropometria: {
    title: 'Avaliação antropométrica', newLbl: 'Nova avaliação',
    schema: [
      { t: 'Protocolo', f: [{ k: 'protocolo', l: 'Protocolo de % gordura', t: 'sel', o: [['pollock3', 'Jackson & Pollock · 3 dobras'], ['pollock7', 'Jackson & Pollock · 7 dobras'], ['durnin', 'Durnin & Womersley · 4 dobras'], ['faulkner', 'Faulkner · 4 dobras'], ['bio', 'Bioimpedância']] }, { k: 'peso', l: 'Peso', u: 'kg', t: 'num' }, { k: 'altura', l: 'Altura', u: 'cm', t: 'num' }] },
      { t: 'Dobras cutâneas (mm)', f: ['pe', 'ax', 'tr', 'se', 'ab', 'si', 'cx', 'bi'].map(k => ({ k, l: DOBRA[k], t: 'num' })) },
      { t: 'Bioimpedância', f: [{ k: 'bio_g', l: '% gordura', t: 'num' }, { k: 'bio_mm', l: 'Massa muscular', u: 'kg', t: 'num' }, { k: 'bio_agua', l: 'Água corporal', u: '%', t: 'num' }, { k: 'bio_visc', l: 'Gordura visceral', u: 'nível', t: 'num' }] },
      { t: 'Circunferências (cm)', f: [['pescoco', 'Pescoço'], ['braco', 'Braço relaxado'], ['braco_c', 'Braço contraído'], ['torax', 'Tórax'], ['cintura', 'Cintura'], ['abdome', 'Abdome'], ['quadril', 'Quadril'], ['coxa', 'Coxa'], ['panturrilha', 'Panturrilha']].map(([k, l]) => ({ k, l, t: 'num' })) },
      { t: 'Observações', f: [{ k: 'obs', l: 'Observações', t: 'area', r: 2 }] }
    ],
    defaults(d, last) { const b = base(d); return { protocolo: last ? last.data.protocolo : 'pollock3', peso: b.peso, altura: b.alt }; },
    vals(x, d) { const r = bodyFat(x, d.patient.sex, d.patient.age || 30); const v = { peso: x.peso, cintura: x.cintura, quadril: x.quadril }; if (r.g != null && ok(x.peso)) { v.gordura = r1(r.g); v.massaMagra = r1(x.peso * (1 - r.g / 100)); } return v; },
    compute(x, d) {
      const r = bodyFat(x, d.patient.sex, d.patient.age || 30), out = [];
      if (r.need) out.push(`<p class="muted">Para este protocolo, preencha: ${r.need.map(k => DOBRA[k]).join(', ')}.</p>`);
      if (r.g != null) { const mg = ok(x.peso) ? x.peso * r.g / 100 : null; out.push(`<div class="cb ok"><b>${nf(r.g)}% de gordura</b><span>${r.sum ? 'Soma das dobras ' + nf(r.sum) + ' mm' : 'Bioimpedância'}${r.D ? ' · densidade ' + nf(r.D, 4) : ''}</span></div>`); if (mg != null) out.push(`<div class="cb"><b>Massa gorda ${nf(mg)} kg</b><span>Massa magra ${nf(x.peso - mg)} kg</span></div>`); }
      if (ok(x.peso) && ok(x.altura)) { const imc = x.peso / (x.altura / 100) ** 2; out.push(`<div class="cb ${IMCc(imc)[1]}"><b>IMC ${nf(imc)}</b><span>${IMCc(imc)[0]}</span></div>`); }
      if (ok(x.cintura) && ok(x.altura)) { const v = x.cintura / x.altura; out.push(`<div class="cb ${v < 0.5 ? 'ok' : 'mod'}"><b>Cintura/estatura ${nf(v, 2)}</b><span>${v < 0.5 ? 'Sem risco aumentado' : 'Adiposidade central'}</span></div>`); }
      if (ok(x.cintura) && ok(x.quadril)) out.push(`<div class="cb"><b>Cintura/quadril ${nf(x.cintura / x.quadril, 2)}</b><span>Ref. < ${d.patient.sex === 'M' ? '0,90' : '0,85'}</span></div>`);
      const prev = recs(d, 'antropometria').find(z => !S.pform || z.id !== S.pform.id);
      if (prev && r.g != null) { const pr = bodyFat(prev.data, d.patient.sex, d.patient.age || 30); if (pr.g != null) out.push(`<div class="cb"><b>Desde ${fmtD(prev.date)}</b><span>Gordura ${delta(pr.g, r.g, 'p.p.')} · Peso ${delta(prev.data.peso, x.peso, 'kg')} · Cintura ${delta(prev.data.cintura, x.cintura, 'cm')}</span></div>`); }
      return `<div class="cbs">${out.join('')}</div>`;
    }
  },
  avaliacao_fisica: {
    title: 'Avaliação física e testes', newLbl: 'Nova avaliação',
    schema: [
      { t: 'Repouso', f: [{ k: 'peso', l: 'Peso', u: 'kg', t: 'num' }, { k: 'fc', l: 'FC repouso', u: 'bpm', t: 'num' }, { k: 'pas', l: 'PA sistólica', u: 'mmHg', t: 'num' }, { k: 'pad', l: 'PA diastólica', u: 'mmHg', t: 'num' }] },
      { t: 'Testes de aptidão', f: [{ k: 'cooper', l: 'Cooper 12 min', u: 'metros', t: 'num' }, { k: 'flexao', l: 'Flexão de braço', u: 'repetições', t: 'num' }, { k: 'abd', l: 'Abdominal 1 min', u: 'repetições', t: 'num' }, { k: 'sentar', l: 'Sentar e alcançar', u: 'cm', t: 'num' }, { k: 'prancha', l: 'Prancha', u: 'segundos', t: 'num' }, { k: 'salto', l: 'Salto vertical', u: 'cm', t: 'num' }, { k: 'agach', l: 'Agachamento 1 min', u: 'repetições', t: 'num' }] },
      { t: 'Força (teste de repetições)', f: [{ k: 'rm', l: 'Carga × repetições até a falha técnica', t: 'rows', c: [{ k: 'ex', l: 'Exercício', list: 'exList' }, { k: 'carga', l: 'Carga (kg)', t: 'num' }, { k: 'reps', l: 'Repetições', t: 'num' }] }] },
      { t: 'Mobilidade e postura', f: [['mob_ombro', 'Ombro'], ['mob_quadril', 'Quadril'], ['mob_tornozelo', 'Tornozelo'], ['mob_coluna', 'Coluna torácica']].map(([k, l]) => ({ k, l, t: 'sel', o: ['Adequada', 'Limitada', 'Dor ao movimento'] })).concat([{ k: 'postura', l: 'Achados posturais e observações', t: 'area', r: 2 }]) }
    ],
    defaults(d, last) { const b = base(d); return { peso: b.peso, fc: b.L.fc, rm: last ? (last.data.rm || []).map(r => ({ ex: r.ex })) : [{ ex: 'Agachamento livre' }, { ex: 'Supino reto' }, { ex: 'Remada curvada' }] }; },
    vals: x => ({ peso: x.peso, fc: x.fc, pas: x.pas, pad: x.pad }),
    compute(x, d) {
      const age = d.patient.age, out = [];
      if (age) { const fcm = 208 - 0.7 * age, rep = ok(x.fc) ? x.fc : null; const z = [[50, 60], [60, 70], [70, 80], [80, 90], [90, 100]];
        out.push(`<div class="cb wide"><b>FC máx. ${r0(fcm)} bpm (Tanaka)</b><span>${rep ? 'Zonas por Karvonen (FC reserva):' : 'Zonas por % da FC máx. (informe a FC de repouso para Karvonen):'}</span><div class="zones">${z.map((r, i) => { const f = p => r0(rep ? rep + (fcm - rep) * p / 100 : fcm * p / 100); return `<span class="z z${i + 1}">Z${i + 1} ${f(r[0])}–${f(r[1])}</span>`; }).join('')}</div></div>`); }
      if (ok(x.cooper)) { const vo2 = (x.cooper - 504.9) / 44.73; out.push(`<div class="cb"><b>VO2máx ${nf(vo2)} mL/kg/min</b><span>Estimado pelo Cooper</span></div>`); }
      const rms = (x.rm || []).map(r => ({ ex: r.ex, e: e1rm(r.carga, r.reps) })).filter(r => r.e && r.ex);
      if (rms.length) out.push(`<div class="cb wide"><b>1RM estimado</b><div class="scroll"><table class="rt ro"><thead><tr><th>Exercício</th><th>Brzycki</th><th>Epley</th><th>70% (hipertrofia)</th></tr></thead><tbody>${rms.map(r => `<tr><td>${esc(r.ex)}</td><td>${nf(r.e.brzycki)} kg</td><td>${nf(r.e.epley)} kg</td><td>${nf(r.e.brzycki * 0.7)} kg</td></tr>`).join('')}</tbody></table></div></div>`);
      const prev = recs(d, 'avaliacao_fisica').find(z => !S.pform || z.id !== S.pform.id);
      if (prev) out.push(`<div class="cb"><b>Desde ${fmtD(prev.date)}</b><span>Cooper ${delta(prev.data.cooper, x.cooper, 'm', 0) || '–'} · Flexão ${delta(prev.data.flexao, x.flexao, '', 0) || '–'} · Prancha ${delta(prev.data.prancha, x.prancha, 's', 0) || '–'}</span></div>`);
      return `<div class="cbs">${out.join('') || '<p class="muted">Preencha os testes para ver as estimativas.</p>'}</div>`;
    }
  },
  periodizacao: {
    title: 'Periodização do programa', newLbl: 'Nova versão do macrociclo',
    schema: [
      { t: 'Macrociclo', f: [{ k: 'inicio', l: 'Início', t: 'date' }, { k: 'modelo', l: 'Modelo', t: 'sel', o: ['Linear', 'Ondulatória', 'Em blocos', 'Autorregulada (RPE)'] }, { k: 'objetivo', l: 'Objetivo do ciclo', wide: 1 }] },
      { t: 'Mesociclos', f: [{ k: 'mesos', l: 'Fases', t: 'rows', c: [{ k: 'nome', l: 'Nome' }, { k: 'fase', l: 'Fase', t: 'sel', o: ['Adaptação anatômica', 'Hipertrofia', 'Força', 'Potência', 'Resistência muscular', 'Condicionamento', 'Deload'] }, { k: 'sem', l: 'Semanas', t: 'num' }, { k: 'int', l: 'Intensidade (%1RM/RPE)' }, { k: 'vol', l: 'Volume', t: 'sel', o: ['Baixo', 'Moderado', 'Alto'] }, { k: 'foco', l: 'Foco' }] }] },
      { t: 'Notas', f: [{ k: 'obs', l: 'Critérios de progressão e observações', t: 'area', r: 2 }] }
    ],
    defaults(d, last) { return last ? clone(last.data) : { inicio: iso(d.patient.start_date) || today(), modelo: 'Linear', mesos: [{ nome: 'Meso 1', fase: 'Adaptação anatômica', sem: 3, int: 'RPE 6–7', vol: 'Moderado', foco: 'Técnica e base' }, { nome: 'Meso 2', fase: 'Hipertrofia', sem: 4, int: '65–75% 1RM', vol: 'Alto', foco: 'Volume progressivo' }, { nome: 'Deload', fase: 'Deload', sem: 1, int: 'RPE 5', vol: 'Baixo', foco: 'Recuperação' }, { nome: 'Meso 3', fase: 'Força', sem: 4, int: '75–85% 1RM', vol: 'Moderado', foco: 'Cargas altas' }] }; },
    compute: x => perTimeline(x)
  },
  plano_terapeutico: {
    title: 'Plano terapêutico integrado', newLbl: 'Revisar plano (nova versão)',
    schema: [
      { t: 'Síntese', f: [{ k: 'resumo', l: 'Diagnóstico e situação atual', t: 'area' }, { k: 'reav', l: 'Próxima reavaliação conjunta', t: 'date' }] },
      { t: 'Metas mensuráveis', f: [{ k: 'metas', l: 'Metas (o progresso é calculado com os registros)', t: 'rows', c: [{ k: 'area', l: 'Responsável', t: 'sel', o: [['medico', 'Médico'], ['nutri', 'Nutrição'], ['personal', 'Personal']] }, { k: 'ind', l: 'Indicador', t: 'sel', o: Object.entries(LBL).map(([k, v]) => [k, v[0]]).concat([['vo2', 'VO2máx'], ['adesao', 'Check-ins (14 dias)']]) }, { k: 'alvo', l: 'Alvo', t: 'num' }, { k: 'prazo', l: 'Prazo', t: 'date' }, { k: 'desc', l: 'Descrição' }] }] },
      { t: 'Intervenções', f: [{ k: 'i_med', l: 'Médico: medicação, exames, condutas', t: 'area', r: 2 }, { k: 'i_nut', l: 'Nutrição: estratégia alimentar', t: 'area', r: 2 }, { k: 'i_per', l: 'Personal: estratégia de treino', t: 'area', r: 2 }, { k: 'i_pac', l: 'Combinados com o paciente', t: 'area', r: 2 }] }
    ],
    compute: (x, d) => goalsHTML(x.metas || [], d)
  },
  suplementacao: {
    title: 'Suplementação e manipulados', newLbl: 'Nova prescrição (copia a última)',
    schema: [
      { t: 'Prescrição', f: [{ k: 'itens', l: 'Itens', t: 'rows', c: [{ k: 'nome', l: 'Suplemento / fórmula' }, { k: 'dose', l: 'Dose' }, { k: 'hora', l: 'Quando' }, { k: 'obj', l: 'Objetivo' }] }, { k: 'obs', l: 'Orientações', t: 'area', r: 2 }] }
    ],
    compute(x, d) {
      const meds = (d.medications || []).filter(m => m.active).map(m => m.name.toLowerCase()).join(' ');
      const it = (x.itens || []).map(i => (i.nome || '').toLowerCase()).join(' '), warn = [];
      if (/cafe[ií]na|termog/.test(it) && ok(d.latest && d.latest.pas) && d.latest.pas >= 140) warn.push('Cafeína/termogênico com PA elevada: avalie com o médico.');
      if (/creatina/.test(it) && ok(d.latest && d.latest.tfge) && d.latest.tfge < 60) warn.push('Creatina com TFGe < 60: discuta com o médico.');
      if (/ferro/.test(it) && /levotirox/.test(meds)) warn.push('Ferro e levotiroxina: tomar com 4 h de intervalo.');
      if (/c[aá]lcio/.test(it) && /levotirox/.test(meds)) warn.push('Cálcio e levotiroxina: tomar com 4 h de intervalo.');
      if (/(ômega|omega)/.test(it) && /(varfarina|anticoag|apixaban|rivaroxaban)/.test(meds)) warn.push('Ômega-3 com anticoagulante: avalie com o médico.');
      return warn.length ? warn.map(w => `<div class="cb high"><b>Atenção</b><span>${esc(w)}</span></div>`).join('') : '<p class="muted" style="font-size:13px">Checagem automática com as medicações ativas e os exames: nenhum alerta. Ela é um apoio; a decisão clínica é do profissional.</p>';
    }
  },
  documento: {
    title: 'Documentos clínicos', newLbl: 'Novo documento',
    schema: [
      { t: 'Documento', f: [{ k: 'tipo', l: 'Tipo', t: 'sel', o: [['receita', 'Receituário'], ['exames', 'Solicitação de exames'], ['atestado', 'Atestado'], ['aptidao', 'Atestado de aptidão física'], ['encaminhamento', 'Encaminhamento'], ['relatorio', 'Relatório médico']] }, { k: 'pacote', l: 'Pacote de exames (preenche a lista)', t: 'sel', o: [['', 'Nenhum'], ...Object.keys(PKG_L).map(k => [k, PKG_L[k]])] }] },
      { t: 'Itens', f: [{ k: 'itens', l: 'Medicamentos ou exames', t: 'rows', c: [{ k: 'nome', l: 'Item' }, { k: 'dose', l: 'Dose / quantidade' }, { k: 'pos', l: 'Posologia / observação' }] }] },
      { t: 'Texto', f: [{ k: 'dias', l: 'Dias de afastamento (atestado)', t: 'num' }, { k: 'cid', l: 'CID-10 (só com autorização do paciente)' }, { k: 'texto', l: 'Texto livre', t: 'area' }] }
    ],
    defaults: () => ({ tipo: 'receita', itens: [{}] }),
    compute: (x, d) => `<div class="docprev">${docHTML(x, d, S.me)}</div>`
  }
};

// ================= peças específicas =================
function calcGET(x) {
  if (!ok(x.peso) || !ok(x.altura) || !ok(x.idade) || !x.sexo) return null;
  const all = Object.entries(EQ).map(([k, e]) => ({ k, l: e.l, v: e.mm && !ok(x.mm) ? null : e.f(x) }));
  const tmb = (all.find(r => r.k === x.eq) || all[0]).v ?? all[0].v;
  const get = tmb * (Number(x.fa) || 1.2) + (Number(x.ex) || 0), vet = get + (Number(x.ajuste) || 0);
  const prot = (Number(x.protkg) || 0) * x.peso, gord = (Number(x.gordkg) || 0) * x.peso, carb = (vet - prot * 4 - gord * 9) / 4;
  return { all, tmb, get, vet, prot, gord, carb, pProt: prot * 4 / vet * 100, pGord: gord * 9 / vet * 100, pCarb: carb * 4 / vet * 100 };
}
// Gasto de exercício pelo treino real: média de sRPE das 4 últimas semanas convertida por MET aproximado.
function exerciseKcal(d) {
  const t = today(), peso = base(d).peso; if (!peso) return null;
  let min = 0, n = 0, pse = 0;
  for (const s of d.sessions || []) if (diff(iso(s.date), t) < 28 && ok(s.minutes)) { min += s.minutes; pse += Number(s.pse) || 6; n++; }
  if (!n) return null;
  const met = 3 + (pse / n) * 0.6; // PSE 5 ≈ 6 MET, PSE 8 ≈ 7,8 MET
  return Math.round(met * peso * (min / 60) / 28);
}
function perTimeline(x) {
  const ms = (x.mesos || []).filter(m => ok(m.sem) && m.sem > 0); if (!ms.length || !x.inicio) return '<p class="muted">Adicione as fases com o número de semanas.</p>';
  const tot = ms.reduce((a, m) => a + Number(m.sem), 0), wk = Math.floor(diff(x.inicio, today()) / 7) + 1;
  let acc = 0;
  return `<div class="tline" role="img" aria-label="Linha do tempo da periodização">${ms.map(m => { const s = acc; acc += Number(m.sem); const on = wk > s && wk <= acc; return `<div class="seg ${on ? 'on' : ''} f-${esc((m.fase || '').split(' ')[0].toLowerCase())}" style="flex:${m.sem}"><b>${esc(m.nome || m.fase)}</b><span>${esc(m.fase || '')} · ${m.sem} sem</span><span>${esc(m.int || '')}</span></div>`; }).join('')}</div>
    <p class="muted" style="font-size:13px;margin:6px 0 0">${wk >= 1 && wk <= tot ? `Semana atual: <b>${wk} de ${tot}</b>` : wk < 1 ? 'Ciclo ainda não começou.' : `Ciclo de ${tot} semanas encerrado: hora de reavaliar.`}</p>`;
}
function goalVal(d, ind) {
  if (ind === 'adesao') return { cur: adherence(d).checkins, ini: null };
  if (ind === 'vo2') { const r = recs(d, 'avaliacao_fisica').filter(z => ok(z.data.cooper)); return r.length ? { cur: (r[0].data.cooper - 504.9) / 44.73, ini: (r[r.length - 1].data.cooper - 504.9) / 44.73 } : {}; }
  const h = (d.hist || {})[ind] || []; return h.length ? { cur: h[h.length - 1].v, ini: h[0].v } : {};
}
function goalsHTML(metas, d) {
  if (!metas.length) return '<p class="muted">Sem metas definidas.</p>';
  return `<div class="goals">${metas.map(m => {
    const { cur, ini } = goalVal(d, m.ind); const lbl = m.ind === 'vo2' ? ['VO2máx', 'mL/kg/min'] : m.ind === 'adesao' ? ['Check-ins em 14 dias', ''] : (LBL[m.ind] || [m.ind || 'Meta', '']);
    let pct = null; if (ok(cur) && ok(m.alvo)) { pct = ok(ini) && ini !== Number(m.alvo) ? (cur - ini) / (m.alvo - ini) * 100 : (cur === Number(m.alvo) ? 100 : null); if (pct != null) pct = Math.max(0, Math.min(100, pct)); }
    const late = m.prazo && m.prazo < today() && (pct == null || pct < 100);
    return `<div class="goal"><div class="gh"><span class="tag">${esc(ROLE[m.area] || 'Equipe')}</span><b>${esc(lbl[0])}</b>${m.prazo ? `<span class="m ${late ? 'err' : ''}">até ${fmtD(m.prazo)}</span>` : ''}</div>
      <div class="gv">${ok(ini) ? `${nf(ini)} → ` : ''}<b>${ok(cur) ? nf(cur) : '–'}</b> / alvo <b>${ok(m.alvo) ? nf(m.alvo) : '–'}</b> ${esc(lbl[1])}</div>
      <div class="mb"><i style="width:${pct ?? 0}%"></i></div>${m.desc ? `<p>${esc(m.desc)}</p>` : ''}</div>`;
  }).join('')}</div>`;
}
function docHTML(x, d, me) {
  const T = { receita: 'Receituário', exames: 'Solicitação de exames', atestado: 'Atestado médico', aptidao: 'Atestado de aptidão física', encaminhamento: 'Encaminhamento', relatorio: 'Relatório médico' }[x.tipo] || 'Documento';
  const itens = (x.itens || []).filter(i => i.nome);
  let body = '';
  if (x.tipo === 'atestado') body = `<p>Atesto, para os devidos fins, que o(a) paciente acima esteve sob meus cuidados nesta data${ok(x.dias) && x.dias > 0 ? `, necessitando de ${x.dias} dia(s) de afastamento de suas atividades a partir de hoje` : ''}.${x.cid ? ` CID-10: ${esc(x.cid)} (informado com autorização do paciente).` : ''}</p>`;
  else if (x.tipo === 'aptidao') body = `<p>Atesto que o(a) paciente acima foi avaliado(a) clinicamente e encontra-se <b>apto(a) para a prática de atividade física</b>${x.texto ? '' : ' supervisionada, respeitando a progressão de intensidade'}.</p>`;
  if (itens.length) body += `<ol class="dl">${itens.map(i => `<li><b>${esc(i.nome)}</b>${i.dose ? ` — ${esc(i.dose)}` : ''}${i.pos ? `<br><span>${esc(i.pos)}</span>` : ''}</li>`).join('')}</ol>`;
  if (x.texto) body += `<p>${esc(x.texto).replace(/\n/g, '<br>')}</p>`;
  return `<div class="doc"><header><div class="dbrand">VITALIS<small>Saúde Metabólica &amp; Performance</small></div><div class="dpro"><b>${esc(me.name)}</b>${esc(me.title || ROLE[me.role] || '')}${me.reg ? `<br>${esc(me.reg)}` : ''}</div></header>
    <h3>${T}</h3><p class="dpat">Paciente: ______________________________________ &nbsp; Código ${esc(d.patient.code)}</p>${body || '<p class="muted">Preencha os itens.</p>'}
    <footer><span>${new Date().toLocaleDateString('pt-BR')}</span><span class="sig">${esc(me.name)}${me.reg ? ' · ' + esc(me.reg) : ''}</span></footer></div>`;
}
function printHTML(html) {
  let el = document.getElementById('printArea'); if (!el) { el = document.createElement('div'); el.id = 'printArea'; document.body.appendChild(el); }
  el.innerHTML = html; document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done); setTimeout(() => window.print(), 50);
}
const printHead = (d, title) => `<div class="doc"><header><div class="dbrand">VITALIS<small>Saúde Metabólica &amp; Performance</small></div><div class="dpro"><b>${esc(title)}</b>Paciente ${esc(d.patient.code)} · ${new Date().toLocaleDateString('pt-BR')}</div></header>`;

// ================= componente de ficha =================
function fichaBlock(d, kind, o = {}) {
  const F = FORMS[kind], list = recs(d, kind), ed = S.pform && S.pform.kind === kind ? S.pform : null;
  if (ed) return `<form class="panel ficha" id="pfF" data-kind="${kind}" novalidate><div class="hd2"><h2>${esc(F.title)}</h2><label class="f inl" for="pfDate">Data<input id="pfDate" type="date" value="${esc(ed.date || today())}" max="${today()}"></label></div>
    ${F.schema.map(sec => `<fieldset class="fs"><legend>${esc(sec.t)}</legend><div class="fields">${sec.f.map(f => fieldHTML(f, ed.data[f.k])).join('')}</div></fieldset>`).join('')}
    ${F.compute ? `<div class="calc" id="pfOut" aria-live="polite">${F.compute(ed.data, d)}</div>` : ''}
    <p id="pfM"></p><div class="actbar"><button type="button" class="btn ghost" id="pfX">Cancelar</button><button class="btn green" type="submit">Salvar ficha</button></div></form>`;
  const last = list[0];
  return `<div class="hd2"><h2>${esc(o.title || F.title)}</h2>${can(kind) ? `<button class="btn green" data-new="${kind}">${list.length ? esc(F.newLbl || 'Nova') : 'Preencher agora'}</button>` : ''}</div>
    ${last ? `<div class="panel"><div class="m">${fmtD(last.date)}/${iso(last.date).slice(0, 4)} · ${esc(ROLE[last.role] || '')} · ${esc(last.author || '')}</div>${F.compute ? `<div class="calc">${F.compute(last.data, d)}</div>` : ''}${o.noRead ? '' : fichaRead(F.schema, last.data)}
      <div class="row" style="margin-top:12px"><button class="btn ghost sm" data-print="${esc(last.id)}">Imprimir / PDF</button>${last.author_id === S.me.id || S.me.role === 'admin' ? `<button class="btn ghost sm" data-edit="${esc(last.id)}">Editar</button>` : ''}</div></div>`
      : `<div class="panel empty"><p>Nenhuma ficha registrada.</p>${o.empty ? `<p class="muted">${esc(o.empty)}</p>` : ''}</div>`}
    ${list.length > 1 ? `<details class="panel hist"><summary>Histórico (${list.length})</summary><ul class="tl">${list.map(r => `<li><div class="row" style="justify-content:space-between"><span><b>${fmtD(r.date)}/${iso(r.date).slice(0, 4)}</b> · ${esc(r.author || '')}${o.sum ? ' · ' + esc(o.sum(r.data) || '') : ''}</span><span class="row"><button class="link" data-open="${esc(r.id)}">abrir</button><button class="link" data-print="${esc(r.id)}">imprimir</button>${r.author_id === S.me.id || S.me.role === 'admin' ? `<button class="link" data-delrec="${esc(r.id)}">excluir</button>` : ''}</span></div></li>`).join('')}</ul></details>` : ''}`;
}
function recPrint(d, r) {
  const F = FORMS[r.kind];
  if (r.kind === 'documento') return printHTML(docHTML(r.data, d, r.author_id === S.me.id ? S.me : { name: r.author || '', role: r.role, reg: '', title: '' }));
  printHTML(`${printHead(d, F.title)}<p class="dpat">Registrado em ${fmtD(r.date)}/${iso(r.date).slice(0, 4)} por ${esc(r.author || '')} (${esc(ROLE[r.role] || '')})</p>${F.compute ? `<div class="calc">${F.compute(r.data, d)}</div>` : ''}${fichaRead(F.schema, r.data)}</div>`);
}

// ================= abas =================
const sub = (key, items, cur) => `<nav class="subnav" aria-label="Seções">${items.map(([k, l]) => `<a href="#/p/${esc(S.pat.patient.id)}/${key}/${k}" class="${cur === k ? 'on' : ''}">${l}</a>`).join('')}</nav>`;
const curSub = def => parts()[3] || def;
function clinicalBanner(d) {
  const am = lastRec(d, 'anamnese_med'); if (!am || !am.data.liberacao) return '<div class="banner mod"><b>Sem liberação médica registrada.</b> O médico registra na anamnese (Clínica).</div>';
  const l = am.data.liberacao, c = { liberado: 'ok', restricoes: 'mod', exames: 'high', nao: 'crit' }[l];
  return `<div class="banner ${c}"><b>${esc(LIBER.find(x => x[0] === l)[1])}</b>${am.data.restr ? ` · ${esc(am.data.restr)}` : ''}${am.data.fcmax ? ` · FC máx. de treino ${am.data.fcmax} bpm` : ''} <span class="m">(${esc(am.author || '')}, ${fmtD(am.date)})</span></div>`;
}

// ---------- Painel 360 ----------
function r360(d) {
  const c = cardio(d), cp = comp(d), ld = load(d), ad = adherence(d), L = d.latest || {}, h = d.hist || {};
  const pt = lastRec(d, 'plano_terapeutico'), w = (h.peso || []);
  const rate = w.length > 1 ? (w[w.length - 1].v - w[0].v) / Math.max(1, diff(w[0].d, w[w.length - 1].d)) * 7 : null;
  const meds = (d.medications || []).filter(m => m.active);
  const smTxt = c.smKnown < 5 ? `${c.smN} de ${c.smKnown} critérios avaliados` : `${c.smN} de 5 critérios`;
  return `${clinicalBanner(d)}
    <div class="hd2"><h2>Risco cardiometabólico</h2><button class="btn ghost sm" id="repBtn">Relatório de evolução (PDF)</button></div>
    <div class="mts">${c.tiles.map(t => tile({ ...t, sp: spark(h[{ IMC: 'peso', 'Pressão arterial': 'pas', HbA1c: 'hba1c' }[t.k]]) })).join('') || '<p class="muted">Lance peso, altura, cintura e exames para ver os indicadores.</p>'}
      <div class="mt ${c.smN >= 3 ? 'high' : c.smN ? 'mod' : 'ok'}"><span class="mk">Síndrome metabólica</span><b>${c.smN >= 3 ? 'Presente' : 'Ausente'}</b><span class="mn">${smTxt}</span><span class="mr">${c.sm.filter(x => x[1]).map(x => x[0]).join(' · ') || 'Nenhum critério alterado'}</span></div></div>
    <p class="muted" style="font-size:12px;margin:4px 0 18px">*Pontos de corte de referência (SBC, IDF, SBD); confirmação diagnóstica é clínica.</p>
    <div class="grid2"><div class="panel"><h2>Composição corporal</h2><div class="mts sm">${cp.map(tile).join('') || '<p class="muted">Sem avaliação de composição. Nutrição ou personal lançam a antropometria.</p>'}</div>
      ${rate != null ? `<p style="margin:10px 0 0">Ritmo de peso: <b>${rate > 0 ? '+' : ''}${nf(rate, 2)} kg/semana</b> ${rate < -1 ? '<span class="tag high">rápido demais</span>' : rate < -0.25 ? '<span class="tag ok">adequado</span>' : ''}</p>` : ''}</div>
      <div class="panel"><h2>Carga de treino e recuperação</h2><div class="mts sm">
        ${tile({ k: 'ACWR (aguda:crônica)', v: ld.acwr != null ? nf(ld.acwr, 2) : '–', u: '', st: ld.zone[1], note: ld.zone[0], ref: '0,8–1,3' })}
        ${tile({ k: 'Prontidão (7 dias)', v: ld.ready != null ? ld.ready : '–', u: '/100', st: ld.ready == null ? '' : ld.ready >= 70 ? 'ok' : ld.ready >= 50 ? 'mod' : 'high', note: `Sono ${ld.sono != null ? nf(ld.sono) + ' h' : '–'} · Energia ${ld.en != null ? nf(ld.en) : '–'}/5` })}
        ${tile({ k: 'Monotonia (Foster)', v: ld.mono != null ? nf(ld.mono, 2) : '–', u: '', st: ld.mono == null ? '' : ld.mono > 2 ? 'high' : 'ok', note: ld.mono > 2 ? 'Pouca variação: risco de overreaching' : 'Variação adequada', ref: '< 2,0' })}</div>
        <h4 style="margin:14px 0 4px">Carga semanal (PSE × minutos)</h4>${bars(ld.weeks, ld.weeks.map((_, i) => i === 7 ? 'atual' : `-${7 - i}s`), { label: 'Carga semanal' })}</div></div>
    <div class="grid2"><div class="panel"><h2>Adesão (14 dias)</h2>${meter(ad.checkins, 14, 'Check-ins', 14)}${meter(ad.treinos, 14, 'Treinos feitos')}${meter(ad.dieta.plano, Math.max(1, ad.checkins), 'Dias no plano alimentar', ad.checkins)}</div>
      <div class="panel"><h2>Medicações ativas</h2>${meds.length ? `<ul class="tl">${meds.map(m => `<li><b>${esc(m.name)}</b> ${esc(m.dose || '')} <span class="m">${esc(m.schedule || '')}</span></li>`).join('')}</ul>` : '<p class="muted">Nenhuma medicação ativa.</p>'}
      ${meds.some(m => /semaglut|tirzepat|liraglut|dulaglut/i.test(m.name)) ? '<div class="banner mod" style="margin-top:10px"><b>Agonista GLP-1:</b> priorize proteína (≥ 1,6 g/kg) e treino de força para preservar massa magra.</div>' : ''}</div></div>
    <div class="panel"><div class="hd2"><h2>Plano terapêutico</h2><a class="btn ghost sm" href="#/p/${esc(d.patient.id)}/plano">${pt ? 'Abrir plano' : 'Criar plano'}</a></div>${pt ? goalsHTML(pt.data.metas || [], d) : '<p class="muted">Defina metas mensuráveis com a equipe: o progresso é calculado automaticamente.</p>'}</div>`;
}
function reportHTML(d) {
  const h = d.hist || {}, keys = ['peso', 'gordura', 'massaMagra', 'cintura', 'pas', 'glicemia', 'hba1c', 'tg', 'hdl', 'ldl'].filter(k => (h[k] || []).length);
  const ad = adherence(d), av = recs(d, 'avaliacao_fisica'), p = d.patient;
  const dayN = p.start_date ? Math.min(90, Math.max(1, diff(iso(p.start_date), today()) + 1)) : null;
  return `${printHead(d, 'Relatório de evolução · VitaFlow 90D')}<p class="dpat">${dayN ? `Dia ${dayN} de 90 · ` : ''}Objetivo: ${esc(p.goal || '')}</p>
    <table class="rt ro"><thead><tr><th>Indicador</th><th>Início</th><th>Atual</th><th>Variação</th></tr></thead><tbody>${keys.map(k => { const a = h[k][0], b = h[k][h[k].length - 1]; return `<tr><td>${esc(LBL[k][0])}</td><td>${nf(a.v)} <small>${fmtD(a.d)}</small></td><td><b>${nf(b.v)}</b> <small>${fmtD(b.d)}</small></td><td>${delta(a.v, b.v, LBL[k][1])}</td></tr>`; }).join('')}</tbody></table>
    ${av.length > 1 ? `<h4>Condicionamento</h4><p>Cooper: ${av[av.length - 1].data.cooper || '–'} → <b>${av[0].data.cooper || '–'} m</b> · Flexões: ${av[av.length - 1].data.flexao || '–'} → <b>${av[0].data.flexao || '–'}</b></p>` : ''}
    <h4>Adesão nos últimos 14 dias</h4><p>${ad.checkins} check-ins · ${ad.treinos} treinos · ${ad.dieta.plano} dias no plano alimentar</p>
    <footer><span>Equipe Vitalis: médico, nutricionista e personal</span></footer></div>`;
}

// ---------- Clínica ----------
function rClinica(d) {
  const s = curSub('anamnese');
  const body = s === 'documentos' ? fichaBlock(d, 'documento', { noRead: true, sum: x => ({ receita: 'Receituário', exames: 'Exames', atestado: 'Atestado', aptidao: 'Aptidão', encaminhamento: 'Encaminhamento', relatorio: 'Relatório' }[x.tipo]) })
    : s === 'exames' ? examsView(d) : fichaBlock(d, 'anamnese_med', { empty: 'Modelo completo: queixa, antecedentes, hábitos, histórico esportivo, PAR-Q, revisão de sistemas, exame físico e liberação para o treino.' });
  return sub('clinica', [['anamnese', 'Anamnese e consulta'], ['exames', 'Exames e tendências'], ['documentos', 'Receitas e documentos']], s) + body;
}
const EXR = { glicemia: [70, 99], hba1c: [4, 5.6], insulina: [2, 15], homa: [0, 2.7], ct: [0, 190], ldl: [0, 130], hdl: [40, 100], tg: [0, 150], tgo: [0, 40], tgp: [0, 41], ggt: [0, 60], creat: [0.5, 1.2], tfge: [90, 200], hb: [12, 17], ferritina: [30, 300], tsh: [0.4, 4.5], vitd: [30, 100], b12: [300, 900], pcr: [0, 3] };
const EXN = { insulina: ['Insulina', 'µUI/mL'], homa: ['HOMA-IR', ''], ct: ['Colesterol total', 'mg/dL'], tgo: ['TGO', 'U/L'], tgp: ['TGP', 'U/L'], ggt: ['Gama-GT', 'U/L'], creat: ['Creatinina', 'mg/dL'], hb: ['Hemoglobina', 'g/dL'], ferritina: ['Ferritina', 'ng/mL'], tsh: ['TSH', 'mUI/L'], b12: ['Vitamina B12', 'pg/mL'], pcr: ['PCR-us', 'mg/L'] };
function examsView(d) {
  const h = d.hist || {}, ks = Object.keys(EXR).filter(k => (h[k] || []).length);
  return `<div class="panel"><h2>Exames com tendência</h2><p class="muted" style="margin-top:0">Faixas de referência gerais; o laboratório e o contexto clínico prevalecem. Lance novos resultados em Registros → Exames.</p>
    ${ks.length ? `<div class="scroll"><table class="rt ro"><thead><tr><th>Exame</th><th>Atual</th><th>Referência</th><th>Anterior</th><th>Tendência</th></tr></thead><tbody>${ks.map(k => { const s = h[k], cur = s[s.length - 1], prev = s[s.length - 2], [lo, hi] = EXR[k], out = cur.v < lo || cur.v > hi, n = LBL[k] || EXN[k] || [k, '']; return `<tr><td>${esc(n[0])}</td><td><b class="${out ? 'err' : ''}">${nf(cur.v, 2)}</b> ${esc(n[1])} <small>${fmtD(cur.d)}</small></td><td>${nf(lo, 1)}–${nf(hi, 1)}</td><td>${prev ? nf(prev.v, 2) + ' ' + delta(prev.v, cur.v, '', 2) : '–'}</td><td>${spark(s)}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">Nenhum exame lançado.</p>'}</div>
    ${(d.examRequests || []).length ? `<div class="panel"><h2>Solicitações</h2><ul class="tl">${d.examRequests.map(r => `<li><b>${fmtD(iso(r.created_at))}</b> · <span class="tag ${r.status === 'pendente' ? 'mod' : 'ok'}">${esc(r.status)}</span> ${esc((r.items || []).join(', '))}</li>`).join('')}</ul></div>` : ''}`;
}

// ---------- Nutrição ----------
function rNutri(d) {
  const s = curSub('visao');
  const body = { visao: nutriOverview, anamnese: x => fichaBlock(x, 'anamnese_nutri'), gasto: x => fichaBlock(x, 'gasto_energetico', { noRead: true, sum: y => { const c = calcGET(y); return c ? `VET ${nf(c.vet, 0)} kcal` : ''; } }), antropometria: x => fichaBlock(x, 'antropometria', { sum: y => { const r = bodyFat(y, x.patient.sex, x.patient.age || 30); return r.g != null ? nf(r.g) + '% gordura' : ''; } }), plano: mpEditor, diario: foodDiary, suplementos: x => fichaBlock(x, 'suplementacao') }[s] || nutriOverview;
  return sub('nutricao', [['visao', 'Visão geral'], ['anamnese', 'Anamnese'], ['gasto', 'Gasto energético'], ['antropometria', 'Antropometria'], ['plano', 'Plano alimentar'], ['diario', 'Diário alimentar'], ['suplementos', 'Suplementação']], s) + body(d);
}
function planTotals(meals) { const t = { kcal: 0, prot: 0, carb: 0, gord: 0, fib: 0 }; for (const m of meals || []) for (const i of m.items || []) for (const k in t) t[k] += Number(i[k]) || 0; return t; }
function nutriOverview(d) {
  const ge = lastRec(d, 'gasto_energetico'), c = ge && calcGET(ge.data), mp = d.mealPlan, tot = mp ? planTotals(mp.data.meals) : null, ad = adherence(d);
  const t = today(), ms = []; for (const x of d.days || []) if (diff(iso(x.date), t) < 14) for (const m of Object.values((x.data || {}).meals || {})) if (m && m.done) ms.push(m);
  const avg = k => { const v = ms.map(m => Number(m[k])).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const ag = (d.days || []).filter(x => diff(iso(x.date), t) < 7).map(x => Number((x.data || {}).agua)).filter(Number.isFinite);
  const goal = (d.patient.plan || {}).waterGlasses;
  return `<div class="mts">
    ${tile({ k: 'VET prescrito', v: c ? nf(c.vet, 0) : '–', u: 'kcal', note: c ? `GET ${nf(c.get, 0)} · ${esc(EQ[ge.data.eq] ? EQ[ge.data.eq].l : '')}` : 'Faça o cálculo em Gasto energético' })}
    ${tile({ k: 'Plano alimentar', v: tot ? nf(tot.kcal, 0) : '–', u: 'kcal', st: c && tot ? (Math.abs(tot.kcal - c.vet) / c.vet < 0.07 ? 'ok' : 'mod') : '', note: mp ? `v${mp.version} · ${mp.sent_at ? 'enviado ' + fmtD(iso(mp.sent_at)) : 'rascunho'}` : 'Sem plano' })}
    ${tile({ k: 'Dias no plano (14 d)', v: `${ad.dieta.plano}/${ad.checkins}`, u: '', st: ad.checkins ? (ad.dieta.plano / ad.checkins >= 0.7 ? 'ok' : 'mod') : '', note: `${ad.dieta.parcial} em parte · ${ad.dieta.fora} fora` })}
    ${tile({ k: 'Fome / saciedade', v: `${avg('fome') != null ? nf(avg('fome')) : '–'} / ${avg('sac') != null ? nf(avg('sac')) : '–'}`, u: '', note: `${ms.length} refeições registradas em 14 dias` })}
    ${tile({ k: 'Água (7 d)', v: ag.length ? nf(ag.reduce((a, b) => a + b, 0) / ag.length) : '–', u: 'copos/dia', st: ag.length && goal ? (ag.reduce((a, b) => a + b, 0) / ag.length >= goal * 0.8 ? 'ok' : 'mod') : '', note: goal ? `Meta ${goal} copos` : '' })}
    ${tile({ k: 'Proteína do plano', v: tot && base(d).peso ? nf(tot.prot / base(d).peso) : '–', u: 'g/kg', st: tot && base(d).peso ? (tot.prot / base(d).peso >= 1.4 ? 'ok' : 'mod') : '', note: tot ? `${nf(tot.prot, 0)} g/dia` : '' })}</div>
    ${c && tot ? `<div class="panel"><h2>Plano × metas</h2>${meter(tot.kcal, c.vet, 'Energia (kcal)', c.vet)}${meter(tot.prot, c.prot, 'Proteína (g)', c.prot)}${meter(tot.carb, c.carb, 'Carboidrato (g)', c.carb)}${meter(tot.gord, c.gord, 'Gordura (g)', c.gord)}${meter(tot.fib, 30, 'Fibras (g)', 30)}</div>` : ''}
    <div class="grid2"><div class="panel"><h2>Evolução de peso</h2><div class="chart" id="nwt" data-pts='${esc(JSON.stringify((d.hist.peso || []).map(p => ({ d: p.d, v: p.v }))))}'></div></div>
    <div class="panel"><h2>Composição</h2><div class="mts sm">${comp(d).map(tile).join('') || '<p class="muted">Sem antropometria.</p>'}</div></div></div>`;
}
// Editor do plano alimentar com base de alimentos, cálculo ao vivo e substituições automáticas.
function mpState(d) {
  if (S.mp && S.mp.pid === d.patient.id) return S.mp;
  const data = d.mealPlan ? clone(d.mealPlan.data) : { meals: [['cafe', '07:00', 'Café da manhã'], ['lanche1', '10:00', 'Lanche da manhã'], ['almoco', '12:30', 'Almoço'], ['lanche2', '16:00', 'Lanche da tarde'], ['jantar', '20:00', 'Jantar']].map(([id, time, name]) => ({ id, time, name, items: [], groups: [], free: '', note: '' })), notes: '', shopping: '' };
  S.mp = { pid: d.patient.id, data, dirty: false }; return S.mp;
}
const itemFromFood = (f, g) => ({ fid: f.id, food: f.name, g, qty: `${nf(g, 0)} g (${nf(g / f.medG, 1)} ${f.med})`, kcal: r1(f.kcal * g / 100), prot: r1(f.prot * g / 100), carb: r1(f.carb * g / 100), gord: r1(f.gord * g / 100), fib: r1(f.fib * g / 100) });
function mpEditor(d) {
  const st = mpState(d), M = st.data.meals, tot = planTotals(M), ge = lastRec(d, 'gasto_energetico'), c = ge && calcGET(ge.data);
  const mp = d.mealPlan, canEd = ['nutri', 'medico', 'admin'].includes(S.me.role);
  return `<datalist id="foodDL">${FOODS.map(f => `<option value="${esc(f.name)}">`).join('')}</datalist>
    <div class="mpbar"><div class="mpt"><b>${nf(tot.kcal, 0)}</b> kcal ${c ? `<span class="m">/ ${nf(c.vet, 0)}</span>` : ''}<span>P ${nf(tot.prot, 0)} g · C ${nf(tot.carb, 0)} g · G ${nf(tot.gord, 0)} g · Fibras ${nf(tot.fib, 0)} g</span>
      ${tot.kcal ? `<div class="macro"><i style="flex:${tot.prot * 4}" class="p"></i><i style="flex:${tot.carb * 4}" class="c"></i><i style="flex:${tot.gord * 9}" class="g"></i></div>` : ''}</div>
      <div class="row">${mp ? `<span class="tag ${mp.sent_at ? 'ok' : ''}">v${mp.version} ${mp.sent_at ? 'enviada ' + fmtD(iso(mp.sent_at)) : 'rascunho'}</span>` : ''}${st.dirty ? '<span class="tag mod">alterações não salvas</span>' : ''}</div></div>
    ${!c ? '<div class="banner mod">Faça o cálculo em <b>Gasto energético</b> para comparar o plano com o VET e os macros.</div>' : ''}
    ${M.map((m, mi) => { const t = planTotals([m]); return `<div class="meal panel"><div class="mh"><input class="mtime" data-mf="time" data-mi="${mi}" value="${esc(m.time)}" aria-label="Horário" ${canEd ? '' : 'disabled'}><input class="mname" data-mf="name" data-mi="${mi}" value="${esc(m.name)}" aria-label="Nome da refeição" ${canEd ? '' : 'disabled'}><span class="mk">${nf(t.kcal, 0)} kcal · P ${nf(t.prot, 0)} g</span>${canEd ? `<button type="button" class="x" data-rmmeal="${mi}" aria-label="Remover refeição">×</button>` : ''}</div>
      <div class="scroll"><table class="rt"><thead><tr><th>Alimento</th><th>Gramas</th><th>Medida</th><th>kcal</th><th>P</th><th>C</th><th>G</th><th></th></tr></thead><tbody>${m.items.map((it, ii) => `<tr><td>${esc(it.food)}</td><td>${it.fid && canEd ? `<input class="gin" type="number" min="0" step="5" data-g="${mi}:${ii}" value="${esc(it.g ?? '')}" aria-label="Gramas">` : esc(it.g ?? '')}</td><td class="m">${esc(it.qty || '')}</td><td>${nf(it.kcal, 0)}</td><td>${nf(it.prot, 0)}</td><td>${nf(it.carb, 0)}</td><td>${nf(it.gord, 0)}</td><td>${canEd ? `<button type="button" class="x" data-rmit="${mi}:${ii}" aria-label="Remover">×</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Sem alimentos.</td></tr>'}</tbody></table></div>
      ${canEd ? `<div class="addf"><input list="foodDL" data-addf="${mi}" placeholder="Buscar alimento na base (TACO)…" aria-label="Adicionar alimento"><input type="number" data-addg="${mi}" placeholder="g" min="1" aria-label="Gramas"><button type="button" class="btn ghost sm" data-addbtn="${mi}">Adicionar</button></div>` : ''}
      ${(m.groups || []).length ? `<div class="subs"><b>Substituições</b>${m.groups.map(g => `<div><span class="tag">${esc(g.name)}</span> ${g.options.map(o => esc(o.label)).join(' · ')}</div>`).join('')}</div>` : ''}
      <label class="f">À vontade / observação<input data-mf="free" data-mi="${mi}" maxlength="160" value="${esc(m.free || '')}" ${canEd ? '' : 'disabled'}></label></div>`; }).join('')}
    ${canEd ? `<div class="row" style="margin-bottom:16px"><button type="button" class="btn ghost" id="mpAddMeal">+ Refeição</button><button type="button" class="btn ghost" id="mpSubs">Gerar substituições automáticas</button><button type="button" class="btn ghost" id="mpShop">Gerar lista de compras</button></div>` : ''}
    <div class="grid2"><label class="f panel">Orientações gerais<textarea id="mpNotes" rows="4" maxlength="1500" ${canEd ? '' : 'disabled'}>${esc(st.data.notes || '')}</textarea></label><label class="f panel">Lista de compras (semana)<textarea id="mpShopT" rows="4" maxlength="2000" ${canEd ? '' : 'disabled'}>${esc(st.data.shopping || '')}</textarea></label></div>
    <div class="actbar">${canEd ? `<button type="button" class="btn ghost" id="mpSave">Salvar rascunho</button><button type="button" class="btn green" id="mpSend">Enviar ao paciente</button>` : ''}<button type="button" class="btn ghost" id="mpPrint">Imprimir / PDF</button></div>`;
}
function bindMp(d) {
  const st = S.mp; if (!st || !$('#mpPrint')) return;
  const rer = () => { const y = window.scrollY; $('#tp').innerHTML = rNutri(d); bindAll(d); window.scrollTo(0, y); };
  const dirty = () => { st.dirty = true; V.S.dirty = true; };
  app().querySelectorAll('[data-mf]').forEach(i => { i.onchange = () => { st.data.meals[+i.dataset.mi][i.dataset.mf] = i.value; dirty(); }; });
  app().querySelectorAll('[data-g]').forEach(i => { i.onchange = () => { const [mi, ii] = i.dataset.g.split(':').map(Number), it = st.data.meals[mi].items[ii], f = FOOD[it.fid]; if (f && Number(i.value) > 0) { st.data.meals[mi].items[ii] = itemFromFood(f, Number(i.value)); dirty(); rer(); } }; });
  app().querySelectorAll('[data-rmit]').forEach(b => { b.onclick = () => { const [mi, ii] = b.dataset.rmit.split(':').map(Number); st.data.meals[mi].items.splice(ii, 1); dirty(); rer(); }; });
  app().querySelectorAll('[data-rmmeal]').forEach(b => { b.onclick = () => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'remover?'; return; } st.data.meals.splice(+b.dataset.rmmeal, 1); dirty(); rer(); }; });
  app().querySelectorAll('[data-addbtn]').forEach(b => { b.onclick = () => { const mi = b.dataset.addbtn, name = $(`[data-addf="${mi}"]`).value.trim(), f = FOODS.find(x => x.name.toLowerCase() === name.toLowerCase()); if (!f) return toast('Escolha um alimento da lista', 1); const g = Number($(`[data-addg="${mi}"]`).value) || f.medG; st.data.meals[+mi].items.push(itemFromFood(f, g)); dirty(); rer(); }; });
  app().querySelectorAll('[data-addf]').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $(`[data-addbtn="${i.dataset.addf}"]`).click(); } }; });
  const am = $('#mpAddMeal'); if (am) am.onclick = () => { st.data.meals.push({ id: 'm' + Date.now().toString(36), time: '', name: 'Ceia', items: [], groups: [], free: '' }); dirty(); rer(); };
  const sb = $('#mpSubs'); if (sb) sb.onclick = () => {
    for (const m of st.data.meals) { const gs = {}; for (const it of m.items) { const f = FOOD[it.fid]; if (!f || !it.kcal || ['Bebidas', 'Suplementos', 'Vegetais'].includes(f.group)) continue; const opts = FOODS.filter(x => x.group === f.group && x.id !== f.id && x.kcal > 0).map(x => ({ x, g: it.kcal / x.kcal * 100 })).filter(o => o.g >= 5 && o.g <= 600).slice(0, 5); if (opts.length) gs[f.group + ' · ' + f.name] = { name: f.group, options: [{ label: `${f.name} ${nf(it.g, 0)} g`, kcal: it.kcal, prot: it.prot }, ...opts.map(o => ({ label: `${o.x.name} ${nf(Math.round(o.g / 5) * 5, 0)} g`, kcal: it.kcal, prot: r1(o.x.prot * o.g / 100) }))].slice(0, 6) }; } m.groups = Object.values(gs).slice(0, 6); }
    dirty(); toast('Substituições por equivalência calórica geradas'); rer();
  };
  const sh = $('#mpShop'); if (sh) sh.onclick = () => { const t = {}; for (const m of st.data.meals) for (const it of m.items) if (it.fid) t[it.food] = (t[it.food] || 0) + (Number(it.g) || 0) * 7; st.data.shopping = Object.entries(t).sort((a, b) => b[1] - a[1]).map(([n, g]) => `• ${n}: ${g >= 1000 ? nf(g / 1000, 1) + ' kg' : nf(g, 0) + ' g'}`).join('\n'); dirty(); rer(); };
  const nt = $('#mpNotes'); if (nt) nt.onchange = () => { st.data.notes = nt.value; dirty(); };
  const sp = $('#mpShopT'); if (sp) sp.onchange = () => { st.data.shopping = sp.value; dirty(); };
  const save = async send => { const t = planTotals(st.data.meals); const ge = lastRec(d, 'gasto_energetico'), c = ge && calcGET(ge.data);
    const body = { ...st.data, kcal: r0(t.kcal), prot: r0(t.prot), carb: r0(t.carb), gord: r0(t.gord), calc: c ? { peso: ge.data.peso, altura: ge.data.altura, idade: ge.data.idade, sexo: ge.data.sexo, fator: Number(ge.data.fa), deficit: ge.data.ajuste, protKg: ge.data.protkg, gordKg: ge.data.gordkg, tmb: r0(c.tmb), get: r0(c.get), kcal: r0(c.vet), prot: r0(c.prot), carb: r0(c.carb), gord: r0(c.gord) } : null };
    try { await api('PUT', `/api/patients/${d.patient.id}/meal-plan`, { data: body, send }); st.dirty = false; V.S.dirty = false; S.mp = null; toast(send ? 'Plano enviado: o paciente já vê no app' : 'Rascunho salvo'); await refreshPat(); } catch (e) { toast(e.message, 1); } };
  const sv = $('#mpSave'); if (sv) sv.onclick = () => save(false);
  const se = $('#mpSend'); if (se) se.onclick = () => save(true);
  $('#mpPrint').onclick = () => { const t = planTotals(st.data.meals); printHTML(`${printHead(d, 'Plano alimentar')}<p class="dpat">${nf(t.kcal, 0)} kcal · Proteína ${nf(t.prot, 0)} g · Carboidrato ${nf(t.carb, 0)} g · Gordura ${nf(t.gord, 0)} g</p>${st.data.meals.map(m => `<h4>${esc(m.time || '')} · ${esc(m.name)}</h4><ul>${m.items.map(i => `<li>${esc(i.food)} — ${esc(i.qty || '')}</li>`).join('')}</ul>${(m.groups || []).map(g => `<p class="m"><b>Substituir ${esc(g.name)}:</b> ${g.options.map(o => esc(o.label)).join(' · ')}</p>`).join('')}${m.free ? `<p class="m">${esc(m.free)}</p>` : ''}`).join('')}${st.data.notes ? `<h4>Orientações</h4><p>${esc(st.data.notes).replace(/\n/g, '<br>')}</p>` : ''}${st.data.shopping ? `<h4>Lista de compras</h4><p>${esc(st.data.shopping).replace(/\n/g, '<br>')}</p>` : ''}</div>`); };
}
function foodDiary(d) {
  const meals = d.mealPlan ? d.mealPlan.data.meals : [], days = (d.days || []).filter(x => diff(iso(x.date), today()) < 14);
  const rv = Object.fromEntries((d.mealReviews || []).map(r => [iso(r.date) + ':' + r.meal_id, r.rating]));
  if (!meals.length) return '<div class="panel empty"><p>O diário alimentar usa as refeições do plano. Envie um plano alimentar primeiro.</p></div>';
  const CH = { plano: ['No plano', 'ok'], parcial: ['Em parte', 'mod'], fora: ['Fora', 'high'], sub: ['Substituiu', 'ok'] };
  return `<div class="panel"><h2>Diário alimentar (14 dias)</h2><p class="muted" style="margin-top:0">O que o paciente registrou em cada refeição, com fome (antes) e saciedade (depois) de 1 a 5. Avalie com um toque: ele recebe o retorno no app.</p>
    ${days.length ? days.map(x => { const v = (x.data || {}).meals || {}; const dt = iso(x.date); return `<div class="fdday"><div class="fdd"><b>${fmtD(dt)}</b><span>${V.WD[new Date(dt + 'T12:00').getDay()]}</span></div><div class="fdm">${meals.map(m => { const r = v[m.id]; const cur = rv[dt + ':' + m.id]; return `<div class="fdc ${r && r.done ? '' : 'miss'}"><span class="mn">${esc(m.name)}</span>${r && r.done ? `<span class="tag ${(CH[r.choice] || [])[1] || ''}">${esc((CH[r.choice] || ['Registrou'])[0])}</span>${r.fome ? `<span class="m">fome ${r.fome} · sac. ${r.sac || '–'}</span>` : ''}${r.nota ? `<p>${esc(r.nota)}</p>` : ''}${r.photo ? `<a href="/api/photos/${esc(r.photo)}" target="_blank" rel="noopener"><img src="/api/photos/${esc(r.photo)}" alt="Foto da refeição" loading="lazy"></a>` : ''}
        <div class="rv">${['plano', 'parcial', 'fora'].map(k => `<button type="button" class="${cur === k ? 'on ' + k : ''}" data-rv="${dt}|${esc(m.id)}|${k}">${{ plano: '👍', parcial: '≈', fora: '✗' }[k]}</button>`).join('')}</div>` : '<span class="m">não registrou</span>'}</div>`; }).join('')}</div></div>`; }).join('') : '<p class="muted">Sem registros nos últimos 14 dias.</p>'}</div>`;
}

// ---------- Performance ----------
function rPerf(d) {
  const s = curSub('visao');
  const body = { visao: perfOverview, avaliacao: x => fichaBlock(x, 'avaliacao_fisica', { sum: y => (ok(y.cooper) ? `VO2 ${nf((y.cooper - 504.9) / 44.73)}` : '') }), antropometria: x => fichaBlock(x, 'antropometria'), periodizacao: x => fichaBlock(x, 'periodizacao'), progressao: progView }[s] || perfOverview;
  return clinicalBanner(d) + sub('performance', [['visao', 'Visão geral'], ['avaliacao', 'Avaliação física'], ['antropometria', 'Composição'], ['periodizacao', 'Periodização'], ['progressao', 'Progressão de cargas']], s) + body(d);
}
function volumeByGroup(d) {
  const g = {};
  for (const w of d.workouts || []) { const n = Array.isArray(w.days) && w.days.length ? w.days.length : 1; for (const x of w.exercises || []) { const k = groupOf(x.name) !== 'Outros' ? groupOf(x.name) : (x.group || 'Outros'); if (k === 'Cardio') continue; g[k] = (g[k] || 0) + (Number(x.sets) || 0) * n; } }
  return g;
}
function perfOverview(d) {
  const ld = load(d), per = lastRec(d, 'periodizacao'), av = lastRec(d, 'avaliacao_fisica'), vg = volumeByGroup(d), gk = Object.keys(vg);
  const planned = (d.workouts || []).reduce((a, w) => a + (Array.isArray(w.days) && w.days.length ? w.days.length : 0), 0);
  return `<div class="mts">
    ${tile({ k: 'Sessões (7 dias)', v: `${ld.sessions7}${planned ? '/' + planned : ''}`, u: '', st: planned ? (ld.sessions7 >= planned ? 'ok' : ld.sessions7 >= planned / 2 ? 'mod' : 'high') : '', note: planned ? 'feitas / planejadas' : 'Defina os dias nas fichas' })}
    ${tile({ k: 'ACWR', v: ld.acwr != null ? nf(ld.acwr, 2) : '–', u: '', st: ld.zone[1], note: ld.zone[0], ref: '0,8–1,3' })}
    ${tile({ k: 'Carga aguda (7 d)', v: nf(ld.acute, 0), u: 'UA', note: `Crônica ${nf(ld.chronic, 0)} UA/semana` })}
    ${tile({ k: 'Prontidão', v: ld.ready ?? '–', u: '/100', st: ld.ready == null ? '' : ld.ready >= 70 ? 'ok' : ld.ready >= 50 ? 'mod' : 'high', note: ld.ready != null && ld.ready < 50 ? 'Reduza o volume hoje' : 'Sono, energia e humor' })}
    ${av && ok(av.data.cooper) ? tile({ k: 'VO2máx estimado', v: nf((av.data.cooper - 504.9) / 44.73), u: 'mL/kg/min', note: 'Cooper ' + fmtD(av.date) }) : ''}</div>
    ${per ? `<div class="panel"><h2>Periodização · ${esc(per.data.modelo || '')}</h2>${perTimeline(per.data)}</div>` : '<div class="banner mod">Sem periodização. Monte o macrociclo em <b>Periodização</b>.</div>'}
    <div class="grid2"><div class="panel"><h2>Volume semanal por grupo muscular</h2>${gk.length ? `${bars(gk.map(k => vg[k]), gk.map(k => (k.length > 9 ? k.slice(0, 8) + '.' : k)), { flat: 1, ref: 10, warn: v => v < 10 || v > 20, label: 'Séries por grupo' })}<p class="muted" style="font-size:13px;margin:4px 0 0">Séries/semana = séries × dias da ficha. Faixa usual para hipertrofia: 10–20 (linha tracejada = 10).</p>` : '<p class="muted">Sem fichas de treino.</p>'}</div>
      <div class="panel"><h2>Carga semanal</h2>${bars(ld.weeks, ld.weeks.map((_, i) => i === 7 ? 'atual' : `-${7 - i}s`), { label: 'Carga semanal' })}<p class="muted" style="font-size:13px;margin:4px 0 0">Evite subir mais de 10–15% por semana fora do planejado.</p></div></div>`;
}
function progView(d) {
  const by = {};
  for (const s of [...(d.sessions || [])].reverse()) for (const x of s.sets || []) { if (!x.ex || !ok(x.load) || !ok(x.reps) || x.done === false) continue; const e = e1rm(Number(x.load), Number(x.reps)); if (!e) continue; const k = x.ex; const dt = iso(s.date); by[k] = by[k] || {}; by[k][dt] = Math.max(by[k][dt] || 0, e.epley); }
  const rows = Object.entries(by).map(([ex, m]) => { const pts = Object.entries(m).sort().map(([dd, v]) => ({ d: dd, v })); return { ex, pts, first: pts[0], last: pts[pts.length - 1] }; }).sort((a, b) => b.pts.length - a.pts.length);
  return `<div class="panel"><h2>Progressão de cargas (1RM estimado por sessão)</h2><p class="muted" style="margin-top:0">Calculado das séries que o paciente marca no app (Epley). Estagnação por 3 semanas sugere ajustar estímulo.</p>
    ${rows.length ? `<div class="scroll"><table class="rt ro"><thead><tr><th>Exercício</th><th>Sessões</th><th>Início</th><th>Atual</th><th>Evolução</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.ex)}</td><td>${r.pts.length}</td><td>${nf(r.first.v)} kg</td><td><b>${nf(r.last.v)} kg</b></td><td>${(() => { const p = (r.last.v / r.first.v - 1) * 100; return `<span class="dl ${p > 0 ? 'pos' : p < 0 ? 'neg' : ''}">${p > 0 ? '+' : ''}${nf(p, 0)}%</span>`; })()}</td><td>${spark(r.pts)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Ainda não há séries registradas com carga.</p>'}</div>`;
}

// ---------- Plano terapêutico ----------
function rPlano(d) {
  return `<div class="banner">Plano único da equipe: metas com responsável, prazo e indicador. O progresso é calculado com os registros de todos (exames, medidas, avaliações e check-ins).</div>` + fichaBlock(d, 'plano_terapeutico', { empty: 'Defina 3 a 6 metas mensuráveis para os 90 dias.' });
}

// ================= ligações =================
const app = () => V.app;
function bindAll(d) {
  const root = $('#tp'); if (!root) return;
  root.querySelectorAll('[data-new]').forEach(b => { b.onclick = () => { const k = b.dataset.new, F = FORMS[k], last = lastRec(d, k); S.pform = { kind: k, date: today(), data: F.defaults ? F.defaults(d, last) : (last ? clone(last.data) : {}) }; rerender(); }; });
  root.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => { const r = d.records.find(x => x.id === b.dataset.edit); S.pform = { kind: r.kind, id: r.id, date: iso(r.date), data: clone(r.data) }; rerender(); }; });
  root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => { const r = d.records.find(x => x.id === b.dataset.open), F = FORMS[r.kind]; const m = modal(`<h2>${esc(F.title)} · ${fmtD(r.date)}</h2>${F.compute ? `<div class="calc">${F.compute(r.data, d)}</div>` : ''}${r.kind === 'documento' ? '' : fichaRead(F.schema, r.data)}<div class="row" style="margin-top:12px"><button class="btn ghost" id="moX">Fechar</button></div>`); m.querySelector('.box').style.maxWidth = '860px'; $('#moX').onclick = () => m.remove(); }; });
  root.querySelectorAll('[data-print]').forEach(b => { b.onclick = () => recPrint(d, d.records.find(x => x.id === b.dataset.print)); });
  root.querySelectorAll('[data-delrec]').forEach(b => { b.onclick = async () => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'confirmar'; return; } try { await api('DELETE', '/api/records/' + b.dataset.delrec); toast('Ficha excluída'); await refreshPat(); } catch (e) { toast(e.message, 1); } }; });
  const f = $('#pfF');
  if (f) {
    const F = FORMS[f.dataset.kind];
    const live = () => { if (!F.compute) return; const x = readFicha(f); if (f.dataset.kind === 'documento' && x.pacote && PKG[x.pacote] && f.dataset.pk !== x.pacote) { f.dataset.pk = x.pacote; const tb = f.querySelector('[data-k="itens"] tbody'); const fd = F.schema[1].f[0]; tb.innerHTML = PKG[x.pacote].map(n => rowHTML(fd, { nome: n })).join(''); bindRows(); } $('#pfOut').innerHTML = F.compute(readFicha(f), d); };
    const bindRows = () => { f.querySelectorAll('[data-rmrow]').forEach(b => { b.onclick = () => { b.closest('tr').remove(); live(); }; }); };
    f.oninput = () => { V.S.dirty = true; live(); }; f.onchange = live;
    f.querySelectorAll('[data-addrow]').forEach(b => { b.onclick = () => { const fd = F.schema.flatMap(s => s.f).find(x => x.k === b.dataset.addrow); f.querySelector(`[data-k="${fd.k}"] tbody`).insertAdjacentHTML('beforeend', rowHTML(fd)); bindRows(); }; });
    bindRows();
    $('#pfX').onclick = () => { S.pform = null; V.S.dirty = false; rerender(); };
    f.onsubmit = async e => {
      e.preventDefault(); const data = readFicha(f); data.label = F.title; if (F.vals) data.vals = F.vals(data, d);
      const btn = f.querySelector('[type=submit]'); V.busy(btn, true);
      try { if (S.pform.id) await api('PUT', '/api/records/' + S.pform.id, { data, date: $('#pfDate').value }); else await api('POST', `/api/patients/${d.patient.id}/records`, { kind: f.dataset.kind, data, date: $('#pfDate').value }); S.pform = null; V.S.dirty = false; toast('Ficha salva'); await refreshPat(); }
      catch (err) { V.busy(btn, false); $('#pfM').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
    };
    f.scrollIntoView({ block: 'start' });
  }
  const rep = $('#repBtn'); if (rep) rep.onclick = () => printHTML(reportHTML(d));
  root.querySelectorAll('[data-rv]').forEach(b => { b.onclick = async () => { const [date, mealId, rating] = b.dataset.rv.split('|'); try { await api('PUT', `/api/patients/${d.patient.id}/meal-reviews`, { date, mealId, rating }); toast('Avaliação enviada ao paciente'); await refreshPat(); } catch (e) { toast(e.message, 1); } }; });
  bindMp(d);
  drawCharts();
}
function rerender() { const y = window.scrollY; V.route(); if (!S.pform) window.scrollTo(0, y); }
// Ao trocar de paciente ou de aba, descarta formulários e rascunhos abertos.
window.addEventListener('hashchange', () => { const p = parts(); const key = p[1] + '/' + p[2] + '/' + (p[3] || ''); if (S.pkey !== key) { S.pform = null; if (S.mp && S.mp.pid !== p[1]) S.mp = null; } S.pkey = key; });

const exList = `<datalist id="exList">${LIB.map(([n]) => `<option value="${esc(n)}">`).join('')}</datalist>`;
window.VPRO = {
  home: { medico: 'painel360', admin: 'painel360', nutri: 'nutricao', personal: 'performance' },
  tabs: [
    { key: 'painel360', label: 'Painel 360', render: d => r360(d), bind: bindAll },
    { key: 'clinica', label: 'Clínica', roles: ['medico', 'admin'], render: d => rClinica(d), bind: bindAll },
    { key: 'nutricao', label: 'Nutrição', roles: ['nutri', 'medico', 'admin'], render: d => rNutri(d), bind: bindAll },
    { key: 'performance', label: 'Performance', roles: ['personal', 'medico', 'admin'], render: d => exList + rPerf(d), bind: bindAll },
    { key: 'plano', label: 'Plano terapêutico', render: d => rPlano(d), bind: bindAll }
  ]
};
})();
