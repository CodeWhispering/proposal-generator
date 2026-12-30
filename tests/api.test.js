import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProposals } from '../server/proposals.js';
import { createProposalsServer } from '../server/app.js';
import { SITE } from '../scripts/exemplos.mjs';

process.emitWarning = () => {};
const KEY = 'chave-de-teste-propostas';
let server, base, site;
const call = async (method, path, { body, key = KEY, raw } = {}) => {
  const headers = {};
  if (key) headers['X-Api-Key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return res;
  return { status: res.status, body: await res.json() };
};
beforeAll(async () => {
  const p = createProposals(':memory:', { now: () => new Date('2026-12-10T13:00:00Z'), publicBaseUrl: 'https://propostas.exemplo.com' });
  site = p.saveTemplate(SITE);
  server = createProposalsServer({ proposals: p, apiKey: KEY, publicBaseUrl: 'https://propostas.exemplo.com', rateLimit: { limit: 10_000, windowMs: 60_000 } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

describe('API', () => {
  let prop, token;
  it('painel exige a chave', async () => {
    expect((await call('GET', '/api/propostas', { key: '' })).status).toBe(401);
    expect(Object.keys((await call('GET', '/api/config')).body.variables)).toContain('empresa_cliente');
  });
  it('cria pelo modelo; envio pede os dados da empresa', async () => {
    prop = (await call('POST', '/api/propostas', { body: { templateId: site.id, clientName: 'Renato Alves', clientCompany: 'Mercado Bom Preço' } })).body;
    const no = await call('POST', `/api/propostas/${prop.id}/envio`);
    expect(no.status).toBe(409);
    expect(no.body.error.details.problems).toEqual(['Preencha os dados da sua empresa.']);
    expect((await call('PUT', '/api/empresa', { body: { name: 'Byte Certo', document: '11.222.333/0001-81' } })).body.document).toBe('11.222.333/0001-81');
    const ok = (await call('POST', `/api/propostas/${prop.id}/envio`)).body;
    token = ok.token;
    expect(ok.publicUrl).toBe(`https://propostas.exemplo.com/proposta.html#${token}`);
  });
  it('cliente vê sem chave, baixa o PDF com o link e aceita', async () => {
    const v = (await call('GET', `/api/publico/${token}?visita=1`, { key: '' })).body;
    expect(v).toMatchObject({ title: 'Site institucional para Mercado Bom Preço', canDecide: true, totalCents: 510000 });
    expect(v).not.toHaveProperty('clientEmail');
    const pdf = await call('GET', `/api/publico/${token}/pdf`, { key: '', raw: true });
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toContain(`proposta-${prop.number}-v1.pdf`);
    const bad = await call('POST', `/api/publico/${token}/aceite`, { key: '', body: { name: 'Renato', email: 'r@b.co', agree: true } });
    expect(bad.status).toBe(422);
    const ok = (await call('POST', `/api/publico/${token}/aceite`, { key: '', body: { name: 'Renato Alves', email: 'renato@bompreco.exemplo', agree: true } })).body;
    expect(ok.status).toBe('aceita');
    expect((await call('GET', `/api/propostas/${prop.id}/verificacao`)).body.intact).toBe(true);
    expect((await call('GET', `/api/propostas/${prop.id}`)).body.views).toBe(1);
  });
  it('código errado dá 404; rascunho não é público', async () => {
    expect((await call('GET', `/api/publico/${'x'.repeat(32)}`, { key: '' })).status).toBe(404);
    const d = (await call('POST', '/api/propostas', { body: { templateId: site.id, clientName: 'Ana' } })).body;
    expect(d.token).toBeNull();
  });
});
