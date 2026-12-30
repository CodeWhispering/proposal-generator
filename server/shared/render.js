/**
 * Montagem do texto da proposta, igual no servidor (PDF, versão aceita) e no painel (prévia).
 * - Variáveis {{cliente}}, {{empresa}}… são trocadas pelos valores da proposta.
 * - Formatação simples: parágrafos, linhas começando com "- " viram lista e **negrito**.
 */
import { formatMoney } from './money.js';
import { formatDate } from './dates.js';

export const VARIABLES = {
  cliente: 'Nome do contato do cliente',
  empresa_cliente: 'Empresa do cliente (ou o nome do contato)',
  empresa: 'Sua empresa',
  titulo: 'Título da proposta',
  numero: 'Número e versão (PROP-2026-0001 v2)',
  data: 'Data da proposta',
  validade: 'Válida até',
  total: 'Valor total',
  prazo: 'Prazo total do cronograma (semanas)',
};

/** Linha do investimento: quantidade inteira × valor unitário. */
export const itemTotal = (it) => Math.max(0, Math.round(Number(it.quantity) || 0)) * Math.max(0, Number(it.unitCents) || 0);
export const totalOf = (items) => (items ?? []).reduce((s, it) => s + itemTotal(it), 0);
export const weeksOf = (timeline) => (timeline ?? []).reduce((s, t) => s + (Number(t.weeks) || 0), 0);

/** Valores das variáveis para uma proposta. */
export function variablesFor(p, companyName) {
  const weeks = weeksOf(p.timeline);
  return {
    cliente: p.clientName ?? '',
    empresa_cliente: p.clientCompany || p.clientName || '',
    empresa: companyName ?? '',
    titulo: p.title ?? '',
    numero: p.number ? `${p.number} v${p.version}` : '',
    data: formatDate(p.date),
    validade: formatDate(p.validUntil),
    total: formatMoney(totalOf(p.items)),
    prazo: weeks ? `${weeks} semana${weeks === 1 ? '' : 's'}` : '',
  };
}

/** Troca as variáveis; as desconhecidas ficam como estão e são devolvidas em `unknown`. */
export function fillVariables(text, vars) {
  const unknown = new Set();
  const out = String(text ?? '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, name) => {
    const key = name.toLowerCase();
    if (key in vars) return vars[key];
    unknown.add(name);
    return m;
  });
  return { text: out, unknown: [...unknown] };
}

/** Blocos de um texto: { type: 'p' | 'ul', lines } com trechos { text, bold }. */
export function blocks(text) {
  const out = [];
  for (const chunk of String(text ?? '').replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    const lines = chunk.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
    if (!lines.length) continue;
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) out.push({ type: 'ul', lines: lines.map((l) => spans(l.replace(/^\s*[-•]\s+/, ''))) });
    else out.push({ type: 'p', lines: [spans(lines.join(' '))] });
  }
  return out;
}
export function spans(line) {
  const parts = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(line))) {
    if (m.index > last) parts.push({ text: line.slice(last, m.index), bold: false });
    parts.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < line.length) parts.push({ text: line.slice(last), bold: false });
  return parts;
}

/** Documento montado: o que o cliente vê, o PDF desenha e a "impressão digital" registra. */
export function renderProposal(p, company) {
  const vars = variablesFor(p, company?.name);
  const unknown = new Set();
  const sections = (p.sections ?? []).map((s) => {
    const title = fillVariables(s.title, vars);
    const body = fillVariables(s.body, vars);
    [...title.unknown, ...body.unknown].forEach((u) => unknown.add(u));
    return { title: title.text, body: body.text, blocks: blocks(body.text) };
  });
  const items = (p.items ?? []).map((it) => ({ description: it.description, quantity: Number(it.quantity), unitCents: Number(it.unitCents), totalCents: itemTotal(it) }));
  const terms = fillVariables(p.paymentTerms, vars);
  terms.unknown.forEach((u) => unknown.add(u));
  return {
    number: p.number,
    version: p.version,
    title: fillVariables(p.title, vars).text,
    date: p.date,
    validUntil: p.validUntil,
    company: { name: company?.name ?? '', document: company?.document ?? '', contact: company?.contact ?? '' },
    client: { name: p.clientName, company: p.clientCompany ?? '' },
    sections,
    items,
    totalCents: totalOf(p.items),
    paymentTerms: terms.text,
    timeline: (p.timeline ?? []).map((t) => ({ phase: t.phase, weeks: Number(t.weeks) })),
    totalWeeks: weeksOf(p.timeline),
    unknown: [...unknown],
  };
}
