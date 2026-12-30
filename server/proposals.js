/**
 * Regras do gerador de propostas: modelos com seções e variáveis, propostas com investimento e
 * cronograma, envio por link, registro de visualizações, versões (a enviada não muda: uma
 * alteração gera a v2), aceite com nome e e-mail e "impressão digital" (SHA-256) do conteúdo
 * aceito, para conferir depois que nada mudou.
 */
import { createHash, randomBytes } from 'node:crypto';
import { openDatabase, transaction } from './db.js';
import { HttpError } from './http.js';
import { addDays, daysBetween, isDate, todayAt } from './shared/dates.js';
import * as cnpj from './shared/cnpj.js';
import { renderProposal } from './shared/render.js';

const MIGRATIONS = [
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE templates (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE COLLATE NOCASE,
     title TEXT NOT NULL,
     sections TEXT NOT NULL,
     items TEXT NOT NULL,
     timeline TEXT NOT NULL,
     payment_terms TEXT NOT NULL,
     validity_days INTEGER NOT NULL
   );
   CREATE TABLE proposals (
     id INTEGER PRIMARY KEY,
     number TEXT NOT NULL,
     version INTEGER NOT NULL,
     token TEXT NOT NULL UNIQUE,
     status TEXT NOT NULL DEFAULT 'rascunho',
     title TEXT NOT NULL,
     client_name TEXT NOT NULL,
     client_company TEXT,
     client_email TEXT,
     date TEXT NOT NULL,
     valid_until TEXT NOT NULL,
     sections TEXT NOT NULL,
     items TEXT NOT NULL,
     timeline TEXT NOT NULL,
     payment_terms TEXT NOT NULL,
     template_id INTEGER,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     sent_at TEXT,
     first_viewed_at TEXT,
     last_viewed_at TEXT,
     views INTEGER NOT NULL DEFAULT 0,
     decided_at TEXT,
     accept_name TEXT,
     accept_email TEXT,
     content_hash TEXT,
     decline_reason TEXT,
     UNIQUE (number, version)
   );`,
];

export const STATUS = { rascunho: 'Rascunho', enviada: 'Enviada', aceita: 'Aceita', recusada: 'Recusada', vencida: 'Vencida', substituida: 'Substituída por nova versão' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fail = (details, message = 'Confira os campos destacados.') => {
  throw new HttpError(422, 'validation_failed', message, details);
};
const text = (v, max) => (typeof v === 'string' ? v.trim().replace(/[ \t]+/g, ' ').slice(0, max) : '');
const long = (v, max) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');
/** Normaliza para comparar o nome digitado no aceite (sem acento, sem diferença de maiúsculas). */
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Impressão digital do documento: SHA-256 de um JSON com ordem de chaves fixa. */
export function contentHash(doc) {
  const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
  const { unknown, ...content } = doc;
  for (const s of content.sections ?? []) delete s.blocks;
  return createHash('sha256').update(JSON.stringify(canonical(content))).digest('hex');
}

function validateContent(input) {
  const d = {};
  const sections = Array.isArray(input.sections) ? input.sections : [];
  if (!sections.length) d.sections = 'Inclua ao menos uma seção.';
  if (sections.length > 30) d.sections = 'No máximo 30 seções.';
  const cleanSections = sections.slice(0, 30).map((s, i) => {
    const t = text(s?.title, 120);
    const b = long(s?.body, 8000);
    if (!t) d[`sections.${i}.title`] = 'Dê um título à seção.';
    if (!b) d[`sections.${i}.body`] = 'Escreva o texto da seção.';
    return { title: t, body: b };
  });
  const items = Array.isArray(input.items) ? input.items : [];
  if (items.length > 60) d.items = 'No máximo 60 itens.';
  const cleanItems = items.slice(0, 60).map((it, i) => {
    const desc = text(it?.description, 200);
    const q = Number(it?.quantity);
    const u = Number(it?.unitCents);
    if (!desc) d[`items.${i}.description`] = 'Descreva o item.';
    if (!Number.isInteger(q) || q < 1 || q > 100_000) d[`items.${i}.quantity`] = 'Quantidade inteira a partir de 1.';
    if (!Number.isSafeInteger(u) || u < 0) d[`items.${i}.unitCents`] = 'Valor inválido.';
    return { description: desc, quantity: q, unitCents: u };
  });
  const timeline = Array.isArray(input.timeline) ? input.timeline : [];
  if (timeline.length > 30) d.timeline = 'No máximo 30 etapas.';
  const cleanTimeline = timeline.slice(0, 30).map((t, i) => {
    const phase = text(t?.phase, 120);
    const w = Number(t?.weeks);
    if (!phase) d[`timeline.${i}.phase`] = 'Nomeie a etapa.';
    if (!Number.isInteger(w) || w < 1 || w > 104) d[`timeline.${i}.weeks`] = 'De 1 a 104 semanas.';
    return { phase, weeks: w };
  });
  return { d, sections: cleanSections, items: cleanItems, timeline: cleanTimeline, paymentTerms: long(input.paymentTerms, 2000) };
}

export function createProposals(file, { now = () => new Date(), utcOffsetMinutes = -180, publicBaseUrl = null } = {}) {
  const db = openDatabase(file, MIGRATIONS);
  const today = () => todayAt(utcOffsetMinutes, now().getTime());
  const stamp = () => now().toISOString();
  const json = (s) => JSON.parse(s);

  const company = () => {
    const r = db.prepare("SELECT value FROM settings WHERE key = 'company'").get();
    return r ? json(r.value) : { name: '', document: '', contact: '', footer: '' };
  };
  const rowOf = (id) => {
    const r = db.prepare('SELECT * FROM proposals WHERE id = ?').get(Number(id));
    if (!r) throw new HttpError(404, 'not_found', 'Proposta não encontrada.');
    return r;
  };
  const rowByToken = (token) => {
    const r = typeof token === 'string' && token.length >= 20 ? db.prepare('SELECT * FROM proposals WHERE token = ?').get(token) : null;
    if (!r || r.status === 'rascunho') throw new HttpError(404, 'not_found', 'Proposta não encontrada. Confira o link recebido.');
    return r;
  };
  /** Situação na data: enviada e passada da validade = vencida. */
  const statusOf = (r) => (r.status === 'enviada' && r.valid_until < today() ? 'vencida' : r.status);
  const base = (r) => ({ number: r.number, version: r.version, title: r.title, clientName: r.client_name, clientCompany: r.client_company, date: r.date, validUntil: r.valid_until, sections: json(r.sections), items: json(r.items), timeline: json(r.timeline), paymentTerms: r.payment_terms });
  function toProposal(r) {
    const status = statusOf(r);
    const doc = renderProposal(base(r), company());
    return {
      id: r.id,
      number: r.number,
      version: r.version,
      code: `${r.number}${r.version > 1 ? ` v${r.version}` : ''}`,
      status,
      statusLabel: STATUS[status],
      title: doc.title,
      clientName: r.client_name,
      clientCompany: r.client_company,
      clientEmail: r.client_email,
      date: r.date,
      validUntil: r.valid_until,
      daysLeft: daysBetween(today(), r.valid_until),
      totalCents: doc.totalCents,
      totalWeeks: doc.totalWeeks,
      sentAt: r.sent_at,
      views: r.views,
      firstViewedAt: r.first_viewed_at,
      lastViewedAt: r.last_viewed_at,
      decidedAt: r.decided_at,
      acceptName: r.accept_name,
      acceptEmail: r.accept_email,
      contentHash: r.content_hash,
      declineReason: r.decline_reason,
      templateId: r.template_id,
      updatedAt: r.updated_at,
    };
  }
  /** Dados da empresa como estavam no aceite (mudar o cadastro depois não altera o documento aceito). */
  const companyFor = (r) => {
    const saved = db.prepare('SELECT value FROM settings WHERE key = ?').get(`accepted-company-${r.id}`);
    return saved ? json(saved.value) : company();
  };
  const publicUrl = (r) => (publicBaseUrl && r.status !== 'rascunho' ? `${publicBaseUrl.replace(/\/$/, '')}/proposta.html#${r.token}` : null);

  function nextNumber() {
    const year = today().slice(0, 4);
    const last = db.prepare('SELECT number FROM proposals WHERE number LIKE ? ORDER BY number DESC LIMIT 1').get(`PROP-${year}-%`);
    return `PROP-${year}-${String(last ? Number(last.number.slice(-4)) + 1 : 1).padStart(4, '0')}`;
  }
  function validateHeader(v) {
    const d = {};
    const o = { title: text(v.title, 160), client_name: text(v.clientName, 120), client_company: text(v.clientCompany, 160) || null, client_email: text(v.clientEmail, 160).toLowerCase() || null, valid_until: v.validUntil };
    if (o.title.length < 3) d.title = 'Dê um título à proposta.';
    if (o.client_name.length < 2) d.clientName = 'Informe o nome do contato.';
    if (o.client_email && !EMAIL.test(o.client_email)) d.clientEmail = 'E-mail inválido.';
    if (!isDate(o.valid_until)) d.validUntil = 'Data de validade inválida.';
    else if (o.valid_until < today()) d.validUntil = 'A validade não pode estar no passado.';
    return { d, o };
  }

  const api = {
    db,
    today,
    close: () => db.close(),

    // ───── empresa e modelos
    company,
    saveCompany(input) {
      const d = {};
      const name = text(input.name, 120);
      if (name.length < 2) d.name = 'Informe o nome da empresa.';
      let document = text(input.document, 30);
      if (document) {
        if (!cnpj.isValid(document)) d.document = 'CNPJ inválido.';
        else document = cnpj.format(document);
      }
      if (Object.keys(d).length) fail(d);
      const c = { name, document, contact: text(input.contact, 200), footer: text(input.footer, 300) };
      db.prepare("INSERT INTO settings (key, value) VALUES ('company', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(c));
      return c;
    },
    templates: () => db.prepare('SELECT * FROM templates ORDER BY name').all().map((t) => ({ id: t.id, name: t.name, title: t.title, sections: json(t.sections), items: json(t.items), timeline: json(t.timeline), paymentTerms: t.payment_terms, validityDays: t.validity_days })),
    saveTemplate(input, id = null) {
      const name = text(input.name, 80);
      const c = validateContent(input);
      const d = { ...c.d };
      if (name.length < 2) d.name = 'Dê um nome ao modelo.';
      else if (db.prepare('SELECT 1 FROM templates WHERE name = ? AND id IS NOT ?').get(name, id ? Number(id) : null)) d.name = 'Já existe um modelo com esse nome.';
      const days = Number(input.validityDays ?? 15);
      if (!Number.isInteger(days) || days < 1 || days > 180) d.validityDays = 'Validade de 1 a 180 dias.';
      if (Object.keys(d).length) fail(d);
      const vals = [name, text(input.title, 160) || name, JSON.stringify(c.sections), JSON.stringify(c.items), JSON.stringify(c.timeline), c.paymentTerms, days];
      if (id) {
        if (!db.prepare('UPDATE templates SET name=?, title=?, sections=?, items=?, timeline=?, payment_terms=?, validity_days=? WHERE id=?').run(...vals, Number(id)).changes) throw new HttpError(404, 'not_found', 'Modelo não encontrado.');
        return api.templates().find((t) => t.id === Number(id));
      }
      const r = db.prepare('INSERT INTO templates (name, title, sections, items, timeline, payment_terms, validity_days) VALUES (?,?,?,?,?,?,?)').run(...vals);
      return api.templates().find((t) => t.id === Number(r.lastInsertRowid));
    },

    // ───── propostas
    list({ status, q } = {}) {
      let rows = db.prepare('SELECT * FROM proposals ORDER BY updated_at DESC, id DESC').all().map(toProposal);
      // mostra só a versão mais recente de cada número
      const latest = new Map();
      for (const p of rows) if (!latest.has(p.number) || latest.get(p.number).version < p.version) latest.set(p.number, p);
      rows = [...latest.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
      if (status) rows = rows.filter((p) => p.status === status);
      if (q) {
        const n = fold(q);
        rows = rows.filter((p) => fold(`${p.number} ${p.title} ${p.clientName} ${p.clientCompany ?? ''}`).includes(n));
      }
      return rows;
    },
    detail(id) {
      const r = rowOf(id);
      const doc = renderProposal(base(r), companyFor(r));
      const versions = db.prepare('SELECT id, version, status, valid_until, sent_at, decided_at FROM proposals WHERE number = ? ORDER BY version').all(r.number).map((v) => ({ id: v.id, version: v.version, status: statusOf(v), sentAt: v.sent_at }));
      return { ...toProposal(r), ...base(r), status: statusOf(r), statusLabel: STATUS[statusOf(r)], document: doc, unknownVariables: doc.unknown, versions, publicUrl: publicUrl(r), token: r.status === 'rascunho' ? null : r.token, editable: r.status === 'rascunho' };
    },
    /** Nova proposta, a partir de um modelo ou do zero. */
    create(input) {
      const tpl = input.templateId ? db.prepare('SELECT * FROM templates WHERE id = ?').get(Number(input.templateId)) : null;
      if (input.templateId && !tpl) fail({ templateId: 'Modelo não encontrado.' });
      const v = {
        title: input.title ?? tpl?.title ?? '',
        clientName: input.clientName,
        clientCompany: input.clientCompany,
        clientEmail: input.clientEmail,
        validUntil: input.validUntil ?? addDays(today(), tpl?.validity_days ?? 15),
        sections: input.sections ?? (tpl ? json(tpl.sections) : [{ title: 'Apresentação', body: 'Olá, {{cliente}}! Segue nossa proposta para {{titulo}}.' }]),
        items: input.items ?? (tpl ? json(tpl.items) : []),
        timeline: input.timeline ?? (tpl ? json(tpl.timeline) : []),
        paymentTerms: input.paymentTerms ?? tpl?.payment_terms ?? '',
      };
      const h = validateHeader(v);
      const c = validateContent(v);
      const d = { ...h.d, ...c.d };
      if (Object.keys(d).length) fail(d);
      const ts = stamp();
      const r = db.prepare('INSERT INTO proposals (number, version, token, title, client_name, client_company, client_email, date, valid_until, sections, items, timeline, payment_terms, template_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(nextNumber(), 1, randomBytes(24).toString('base64url'), h.o.title, h.o.client_name, h.o.client_company, h.o.client_email, today(), h.o.valid_until, JSON.stringify(c.sections), JSON.stringify(c.items), JSON.stringify(c.timeline), c.paymentTerms, tpl?.id ?? null, ts, ts);
      return api.detail(Number(r.lastInsertRowid));
    },
    /** Só rascunhos são editados. Uma proposta enviada muda por nova versão. */
    update(id, input) {
      const r = rowOf(id);
      if (r.status !== 'rascunho') throw new HttpError(409, 'locked', 'Proposta já enviada: crie uma nova versão para alterar.');
      const cur = base(r);
      const v = { ...cur, clientEmail: r.client_email, ...input };
      const h = validateHeader(v);
      const c = validateContent(v);
      const d = { ...h.d, ...c.d };
      if (Object.keys(d).length) fail(d);
      db.prepare('UPDATE proposals SET title=?, client_name=?, client_company=?, client_email=?, valid_until=?, sections=?, items=?, timeline=?, payment_terms=?, updated_at=? WHERE id=?').run(h.o.title, h.o.client_name, h.o.client_company, h.o.client_email, h.o.valid_until, JSON.stringify(c.sections), JSON.stringify(c.items), JSON.stringify(c.timeline), c.paymentTerms, stamp(), r.id);
      return api.detail(r.id);
    },
    remove(id) {
      const r = rowOf(id);
      if (r.status !== 'rascunho') throw new HttpError(409, 'locked', 'Só rascunhos podem ser excluídos.');
      db.prepare('DELETE FROM proposals WHERE id = ?').run(r.id);
      return { removed: r.id };
    },
    /** Envia: confere variáveis desconhecidas, valor e validade; gera o link. */
    send(id) {
      const r = rowOf(id);
      if (r.status !== 'rascunho') throw new HttpError(409, 'already_sent', 'Esta proposta já foi enviada.');
      const doc = renderProposal(base(r), company());
      const problems = [];
      if (doc.unknown.length) problems.push(`Variáveis desconhecidas: ${doc.unknown.map((u) => `{{${u}}}`).join(', ')}.`);
      if (!doc.items.length) problems.push('Inclua ao menos um item no investimento.');
      if (!company().name) problems.push('Preencha os dados da sua empresa.');
      if (r.valid_until < today()) problems.push('A validade já passou.');
      if (problems.length) throw new HttpError(409, 'not_ready', 'A proposta ainda não pode ser enviada.', { problems });
      db.prepare("UPDATE proposals SET status = 'enviada', sent_at = ?, date = ?, updated_at = ? WHERE id = ?").run(stamp(), today(), stamp(), r.id);
      return api.detail(r.id);
    },
    /** Nova versão (rascunho) a partir de uma enviada, recusada ou vencida; a anterior fica como substituída. */
    newVersion(id) {
      const r = rowOf(id);
      const st = statusOf(r);
      if (!['enviada', 'recusada', 'vencida'].includes(st)) throw new HttpError(409, 'not_allowed', st === 'aceita' ? 'Proposta aceita não muda: faça um aditivo ou uma nova proposta.' : 'Só propostas enviadas, recusadas ou vencidas ganham nova versão.');
      if (db.prepare('SELECT 1 FROM proposals WHERE number = ? AND version > ?').get(r.number, r.version)) throw new HttpError(409, 'has_newer', 'Já existe uma versão mais nova desta proposta.');
      return transaction(db, () => {
        const ts = stamp();
        const valid = r.valid_until < today() ? addDays(today(), 15) : r.valid_until;
        const n = db.prepare('INSERT INTO proposals (number, version, token, title, client_name, client_company, client_email, date, valid_until, sections, items, timeline, payment_terms, template_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(r.number, r.version + 1, randomBytes(24).toString('base64url'), r.title, r.client_name, r.client_company, r.client_email, today(), valid, r.sections, r.items, r.timeline, r.payment_terms, r.template_id, ts, ts);
        if (r.status === 'enviada') db.prepare("UPDATE proposals SET status = 'substituida', updated_at = ? WHERE id = ?").run(ts, r.id);
        return api.detail(Number(n.lastInsertRowid));
      });
    },
    duplicate(id, { clientName, clientCompany, clientEmail } = {}) {
      const r = rowOf(id);
      return api.create({ ...base(r), clientName: clientName ?? r.client_name, clientCompany: clientCompany ?? r.client_company, clientEmail: clientEmail ?? r.client_email, validUntil: addDays(today(), 15), templateId: null });
    },
    /** Confere se o conteúdo aceito continua igual (recalcula a impressão digital). */
    verify(id) {
      const r = rowOf(id);
      if (r.status !== 'aceita') throw new HttpError(409, 'not_accepted', 'Só propostas aceitas têm impressão digital.');
      const computed = contentHash(renderProposal(base(r), companyFor(r)));
      return { stored: r.content_hash, computed, intact: computed === r.content_hash };
    },

    // ───── lado do cliente (pelo link)
    publicView(token, { countView = false } = {}) {
      const r = rowByToken(token);
      if (countView) db.prepare('UPDATE proposals SET views = views + 1, first_viewed_at = COALESCE(first_viewed_at, ?), last_viewed_at = ? WHERE id = ?').run(stamp(), stamp(), r.id);
      const st = statusOf(r);
      const doc = renderProposal(base(r), companyFor(r));
      delete doc.unknown;
      const newer = db.prepare("SELECT token FROM proposals WHERE number = ? AND version > ? AND status != 'rascunho' ORDER BY version DESC LIMIT 1").get(r.number, r.version);
      return { ...doc, status: st, statusLabel: STATUS[st], canDecide: st === 'enviada', decidedAt: r.decided_at, acceptName: r.accept_name, contentHash: r.content_hash, declineReason: r.decline_reason, newerToken: newer?.token ?? null };
    },
    /** Aceite: nome igual ao do contato (sem diferença de acento/maiúsculas), e-mail e confirmação. */
    accept(token, { name, email, agree }) {
      const r = rowByToken(token);
      const st = statusOf(r);
      if (st !== 'enviada') throw new HttpError(409, 'not_open', st === 'vencida' ? 'A validade desta proposta passou. Peça uma nova versão.' : `Esta proposta está ${STATUS[st].toLowerCase()}.`);
      const d = {};
      const n = text(name, 120);
      if (fold(n) !== fold(r.client_name)) d.name = `Digite o nome do contato como está na proposta (${r.client_name}).`;
      const e = text(email, 160).toLowerCase();
      if (!EMAIL.test(e)) d.email = 'E-mail inválido.';
      if (agree !== true) d.agree = 'Marque que leu e aceita a proposta.';
      if (Object.keys(d).length) fail(d);
      return transaction(db, () => {
        // guarda os dados da empresa como estavam: mudar o cadastro depois não altera o aceito
        db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(`accepted-company-${r.id}`, JSON.stringify(company()));
        const hash = contentHash(renderProposal(base(r), company()));
        db.prepare("UPDATE proposals SET status = 'aceita', decided_at = ?, accept_name = ?, accept_email = ?, content_hash = ?, updated_at = ? WHERE id = ? AND status = 'enviada'").run(stamp(), n, e, hash, stamp(), r.id);
        return api.publicView(token);
      });
    },
    decline(token, { reason }) {
      const r = rowByToken(token);
      if (statusOf(r) !== 'enviada') throw new HttpError(409, 'not_open', 'Esta proposta não está aberta para resposta.');
      db.prepare("UPDATE proposals SET status = 'recusada', decided_at = ?, decline_reason = ?, updated_at = ? WHERE id = ?").run(stamp(), text(reason, 500) || null, stamp(), r.id);
      return api.publicView(token);
    },
    documentFor(id) {
      const r = rowOf(id);
      return { doc: renderProposal(base(r), companyFor(r)), proposal: toProposal(r), footer: companyFor(r).footer };
    },

    // ───── números
    summary() {
      const all = db.prepare('SELECT * FROM proposals').all().map(toProposal);
      const latest = api.list();
      const sent = all.filter((p) => p.sentAt && p.status !== 'substituida');
      const accepted = sent.filter((p) => p.status === 'aceita');
      const decided = sent.filter((p) => ['aceita', 'recusada'].includes(p.status));
      const days = accepted.map((p) => daysBetween(todayAt(utcOffsetMinutes, Date.parse(p.sentAt)), todayAt(utcOffsetMinutes, Date.parse(p.decidedAt))));
      return {
        counts: Object.fromEntries(Object.keys(STATUS).map((k) => [k, latest.filter((p) => p.status === k).length])),
        openCents: latest.filter((p) => p.status === 'enviada').reduce((s, p) => s + p.totalCents, 0),
        acceptedCents: accepted.reduce((s, p) => s + p.totalCents, 0),
        acceptRate: decided.length ? Math.round((accepted.length / decided.length) * 100) : null,
        avgDaysToAccept: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
        notViewed: latest.filter((p) => p.status === 'enviada' && !p.views).length,
        expiringSoon: latest.filter((p) => p.status === 'enviada' && p.daysLeft <= 3).length,
      };
    },
  };
  return api;
}

