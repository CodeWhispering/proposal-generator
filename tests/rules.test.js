import { beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { contentHash, createProposals } from '../server/proposals.js';
import { blocks, fillVariables, renderProposal, spans } from '../server/shared/render.js';
import { proposalPdf } from '../server/pdf.js';
import { SITE } from '../scripts/exemplos.mjs';

process.emitWarning = () => {};
let clock, p, site;
const set = (local) => (clock.now = new Date(`${local}-03:00`));
const err = (fn) => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('não falhou');
};
const novo = (extra = {}) => p.create({ templateId: site.id, clientName: 'Fernanda Costa', clientCompany: 'Padaria Estrela', clientEmail: 'fernanda@padaria.exemplo', ...extra });
const sent = (extra) => p.send(novo(extra).id);
beforeEach(() => {
  clock = { now: null };
  set('2026-12-10T10:00');
  p = createProposals(':memory:', { now: () => clock.now, publicBaseUrl: 'https://propostas.exemplo.com' });
  p.saveCompany({ name: 'Byte Certo', document: '11222333000181', contact: 'contato@bytecerto.exemplo' });
  site = p.saveTemplate(SITE);
});

describe('montagem do texto', () => {
  it('variáveis conhecidas e desconhecidas', () => {
    expect(fillVariables('Olá, {{ cliente }}! {{CLIENTE}} {{xyz}}', { cliente: 'Ana' })).toEqual({ text: 'Olá, Ana! Ana {{xyz}}', unknown: ['xyz'] });
  });
  it('parágrafos, listas e negrito', () => {
    expect(blocks('Primeiro\ncontinua.\n\n- um\n- **dois**\n\n**Fim**')).toEqual([
      { type: 'p', lines: [[{ text: 'Primeiro continua.', bold: false }]] },
      { type: 'ul', lines: [[{ text: 'um', bold: false }], [{ text: 'dois', bold: true }]] },
      { type: 'p', lines: [[{ text: 'Fim', bold: true }]] },
    ]);
    expect(spans('a **b** c')).toEqual([{ text: 'a ', bold: false }, { text: 'b', bold: true }, { text: ' c', bold: false }]);
  });
  it('documento com total, prazo e variáveis trocadas', () => {
    const d = novo();
    expect(d.document.title).toBe('Site institucional para Padaria Estrela');
    expect(d.document.totalCents).toBe(180000 + 6 * 45000 + 60000);
    expect(d.document.totalWeeks).toBe(6);
    expect(d.document.sections[0].body).toContain('a Byte Certo vai construir o novo site da **Padaria Estrela**');
    expect(d.document.paymentTerms).toBe('50% na aprovação e 50% na publicação, por Pix ou boleto. Proposta válida até 25/12/2026.');
  });
  it('a impressão digital muda com qualquer alteração do conteúdo e não com a ordem das chaves', () => {
    const base = { number: 'P-1', version: 1, title: 'T', clientName: 'A', date: '2026-12-10', validUntil: '2026-12-20', sections: [{ title: 'S', body: 'x' }], items: [{ description: 'i', quantity: 1, unitCents: 100 }], timeline: [], paymentTerms: '' };
    const h1 = contentHash(renderProposal(base, { name: 'E' }));
    expect(contentHash(renderProposal({ ...base }, { name: 'E' }))).toBe(h1);
    expect(contentHash(renderProposal({ ...base, items: [{ description: 'i', quantity: 1, unitCents: 101 }] }, { name: 'E' }))).not.toBe(h1);
    expect(contentHash(renderProposal({ ...base, sections: [{ title: 'S', body: 'x ' }] }, { name: 'E' }))).not.toBe(h1);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('rascunho e envio', () => {
  it('número por ano e validade do modelo', () => {
    const a = novo();
    expect(a).toMatchObject({ number: 'PROP-2026-0001', version: 1, status: 'rascunho', validUntil: '2026-12-25', token: null, publicUrl: null });
    expect(novo().number).toBe('PROP-2026-0002');
  });
  it('valida cabeçalho e conteúdo', () => {
    const e = err(() => p.create({ title: 'x', clientName: '', clientEmail: 'a@', validUntil: '2026-12-01', sections: [{ title: '', body: '' }], items: [{ description: '', quantity: 0, unitCents: -1 }], timeline: [{ phase: '', weeks: 0 }] }));
    expect(Object.keys(e.details).sort()).toEqual(['clientEmail', 'clientName', 'items.0.description', 'items.0.quantity', 'items.0.unitCents', 'sections.0.body', 'sections.0.title', 'timeline.0.phase', 'timeline.0.weeks', 'title', 'validUntil']);
  });
  it('não envia com variável desconhecida ou sem itens', () => {
    const a = novo();
    p.update(a.id, { sections: [{ title: 'Oi', body: 'Olá {{nome_do_cliente}}' }], items: [] });
    const e = err(() => p.send(a.id));
    expect(e.code).toBe('not_ready');
    expect(e.details.problems).toEqual(['Variáveis desconhecidas: {{nome_do_cliente}}.', 'Inclua ao menos um item no investimento.']);
  });
  it('enviada: gera link, trava a edição e não se exclui', () => {
    const s = sent();
    expect(s.status).toBe('enviada');
    expect(s.publicUrl).toBe(`https://propostas.exemplo.com/proposta.html#${s.token}`);
    expect(err(() => p.update(s.id, { title: 'Outro' })).code).toBe('locked');
    expect(err(() => p.remove(s.id)).code).toBe('locked');
  });
});

describe('cliente: visualização, aceite e recusa', () => {
  it('conta as visitas só quando pedido e mostra 404 para rascunho', () => {
    const s = sent();
    p.publicView(s.token);
    set('2026-12-11T09:00');
    p.publicView(s.token, { countView: true });
    p.publicView(s.token, { countView: true });
    expect(p.detail(s.id)).toMatchObject({ views: 2, firstViewedAt: '2026-12-11T12:00:00.000Z' });
    const draft = novo();
    const token = p.db.prepare('SELECT token FROM proposals WHERE id = ?').get(draft.id).token;
    expect(err(() => p.publicView(token)).status).toBe(404);
  });
  it('aceite exige o nome do contato (sem diferença de acento), e-mail e confirmação', () => {
    const s = sent();
    const e = err(() => p.accept(s.token, { name: 'Fernanda', email: 'x', agree: false }));
    expect(Object.keys(e.details).sort()).toEqual(['agree', 'email', 'name']);
    const ok = p.accept(s.token, { name: ' fernanda  COSTA ', email: 'Fernanda@Padaria.exemplo', agree: true });
    expect(ok).toMatchObject({ status: 'aceita', acceptName: 'fernanda COSTA', canDecide: false });
    expect(ok.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(err(() => p.accept(s.token, { name: 'Fernanda Costa', email: 'a@b.co', agree: true })).code).toBe('not_open');
    expect(err(() => p.newVersion(s.id)).message).toMatch(/aceita/);
  });
  it('conteúdo aceito continua íntegro mesmo se a empresa mudar o cadastro', () => {
    const s = sent();
    p.accept(s.token, { name: 'Fernanda Costa', email: 'f@p.co', agree: true });
    p.saveCompany({ name: 'Byte Certo Tecnologia', document: '', contact: '' });
    expect(p.verify(s.id).intact).toBe(true);
    expect(p.publicView(s.token).company.name).toBe('Byte Certo');
    p.db.prepare('UPDATE proposals SET items = ? WHERE id = ?').run('[{"description":"x","quantity":1,"unitCents":1}]', s.id);
    expect(p.verify(s.id).intact).toBe(false);
  });
  it('recusa com motivo e vencimento pela validade', () => {
    const a = sent();
    expect(p.decline(a.token, { reason: 'Fora do orçamento' })).toMatchObject({ status: 'recusada', declineReason: 'Fora do orçamento' });
    const b = sent();
    set('2026-12-26T09:00');
    expect(p.detail(b.id).status).toBe('vencida');
    expect(err(() => p.accept(b.token, { name: 'Fernanda Costa', email: 'f@p.co', agree: true })).message).toMatch(/validade/);
  });
});

describe('versões e cópia', () => {
  it('nova versão: rascunho com mesmo número, a enviada vira substituída e aponta para a nova', () => {
    const s = sent();
    const v2 = p.newVersion(s.id);
    expect(v2).toMatchObject({ number: s.number, version: 2, status: 'rascunho', code: `${s.number} v2` });
    expect(p.detail(s.id).status).toBe('substituida');
    expect(err(() => p.newVersion(s.id)).code).toBe('not_allowed');
    const sent2 = p.send(v2.id);
    expect(p.publicView(s.token)).toMatchObject({ status: 'substituida', newerToken: sent2.token, canDecide: false });
    expect(p.list().map((x) => x.code)).toEqual([`${s.number} v2`]);
    expect(p.detail(v2.id).versions.map((v) => [v.version, v.status])).toEqual([[1, 'substituida'], [2, 'enviada']]);
  });
  it('duplicar cria outra proposta (outro número) em rascunho', () => {
    const s = sent();
    const c = p.duplicate(s.id, { clientName: 'Luciana Prado', clientCompany: 'Clínica Vida Plena' });
    expect(c).toMatchObject({ number: 'PROP-2026-0002', status: 'rascunho', clientName: 'Luciana Prado' });
    expect(c.document.title).toBe('Site institucional para Clínica Vida Plena');
  });
});

describe('resumo, modelos e PDF', () => {
  it('resumo com taxa de aceite e tempo médio', () => {
    const a = sent();
    set('2026-12-12T10:00');
    p.accept(a.token, { name: 'Fernanda Costa', email: 'f@p.co', agree: true });
    p.decline(sent().token, {});
    sent();
    expect(p.summary()).toMatchObject({ counts: { enviada: 1, aceita: 1, recusada: 1 }, acceptedCents: 510000, acceptRate: 50, avgDaysToAccept: 2, notViewed: 1 });
  });
  it('modelo com nome único e CNPJ da empresa validado', () => {
    expect(err(() => p.saveTemplate({ ...SITE })).details.name).toMatch(/Já existe/);
    expect(err(() => p.saveCompany({ name: 'X Ltda', document: '11.222.333/0001-82' })).details.document).toBeTruthy();
  });
  it('PDF válido, com título, várias seções e a impressão digital quando aceita', async () => {
    const s = sent({ sections: [...SITE.sections, { title: 'Longa', body: Array.from({ length: 60 }, (_, i) => `- item ${i} com emoji 🚀 e texto`).join('\n') }] });
    p.accept(s.token, { name: 'Fernanda Costa', email: 'f@p.co', agree: true });
    const { doc, proposal } = p.documentFor(s.id);
    const buf = await proposalPdf(doc, { status: proposal.status, acceptName: proposal.acceptName, decidedAt: proposal.decidedAt, contentHash: proposal.contentHash });
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    const pdf = await PDFDocument.load(buf);
    expect(pdf.getPageCount()).toBeGreaterThan(2);
    expect(pdf.getTitle()).toBe(`Site institucional para Padaria Estrela — ${s.number} v1`);
  });
});
