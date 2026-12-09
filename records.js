// Vitalis · fichas estruturadas por disciplina.
// Cada ficha é um documento JSON com um "kind"; quem pode criar depende da disciplina.
module.exports = (app, X) => {
  const { q, auth, staff, wrap, bad, audit, num, isDate, IDENT, VAL_KEYS } = X;
  const ALL = ['admin', 'medico', 'nutri', 'personal'];
  const KINDS = {
    anamnese_med: ['admin', 'medico'],
    documento: ['admin', 'medico'],
    anamnese_nutri: ['admin', 'medico', 'nutri'],
    gasto_energetico: ['admin', 'medico', 'nutri'],
    suplementacao: ['admin', 'medico', 'nutri'],
    anamnese_esporte: ALL,
    antropometria: ALL,
    avaliacao_fisica: ['admin', 'medico', 'personal'],
    periodizacao: ['admin', 'medico', 'personal'],
    plano_terapeutico: ALL
  };
  // Textos livres não podem trazer CPF, telefone ou e-mail (LGPD).
  const texts = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) texts(x, out); return out; };
  const check = (kind, data, role) => {
    if (!KINDS[kind]) return 'Tipo de ficha inválido';
    if (!KINDS[kind].includes(role)) return 'Sua função não preenche esta ficha';
    if (!data || typeof data !== 'object' || Array.isArray(data)) return 'Ficha vazia';
    if (JSON.stringify(data).length > 60000) return 'Ficha grande demais';
    if (texts(data).some(t => IDENT.test(t))) return 'Remova CPF, telefone ou e-mail do texto';
    return null;
  };
  // Medidas de antropometria/avaliação também entram no histórico (curvas e alertas).
  const syncMeasures = async (req, pid, date, data) => {
    const v = data && data.vals; if (!v) return;
    const vals = {}; for (const k of VAL_KEYS) { const n = num(v[k]); if (n != null) vals[k] = n; }
    if (Object.keys(vals).length) await q("insert into entries(patient_id,type,date,role,author_id,text,vals) values($1,'measure',$2,$3,$4,$5,$6)", [pid, date, req.user.role, req.user.id, 'Lançado pela ficha de ' + (data.label || 'avaliação'), vals]);
  };

  app.post('/api/patients/:id/records', auth, staff, wrap(async (req, res) => {
    const { kind, data } = req.body || {}; const date = isDate(req.body.date) ? req.body.date : new Date().toISOString().slice(0, 10);
    const err = check(kind, data, req.user.role); if (err) return bad(res, err, err.startsWith('Sua') ? 403 : 400);
    if (!(await q('select 1 from patients where id=$1', [req.params.id])).rows[0]) return bad(res, 'Não encontrado', 404);
    const r = await q('insert into records(patient_id,kind,date,role,author_id,data) values($1,$2,$3,$4,$5,$6) returning id', [req.params.id, kind, date, req.user.role, req.user.id, data]);
    if (['antropometria', 'avaliacao_fisica', 'anamnese_med'].includes(kind)) await syncMeasures(req, req.params.id, date, data);
    audit(req, 'record_create', req.params.id, { kind }); res.json({ ok: true, id: r.rows[0].id });
  }));
  app.put('/api/records/:id', auth, staff, wrap(async (req, res) => {
    const r = (await q('select * from records where id=$1', [req.params.id])).rows[0];
    if (!r) return bad(res, 'Não encontrado', 404);
    if (r.author_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'Só quem criou a ficha pode alterá-la', 403);
    const err = check(r.kind, req.body.data, req.user.role); if (err) return bad(res, err);
    await q('update records set data=$1, date=coalesce($2,date), updated_at=now() where id=$3', [req.body.data, isDate(req.body.date) ? req.body.date : null, r.id]);
    audit(req, 'record_update', r.patient_id, { kind: r.kind }); res.json({ ok: true });
  }));
  app.delete('/api/records/:id', auth, staff, wrap(async (req, res) => {
    const r = (await q('select * from records where id=$1', [req.params.id])).rows[0];
    if (!r) return bad(res, 'Não encontrado', 404);
    if (r.author_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'Só quem criou a ficha pode excluí-la', 403);
    await q('delete from records where id=$1', [r.id]); audit(req, 'record_delete', r.patient_id, { kind: r.kind }); res.json({ ok: true });
  }));
};
