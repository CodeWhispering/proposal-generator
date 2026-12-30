/**
 * API do gerador de propostas.
 * - /api/publico/:codigo é pública: o cliente vê a proposta, baixa o PDF, aceita ou recusa.
 *   O código vai depois do "#" na página, então não aparece em logs nem no Referer.
 * - O resto é do painel e, com API_KEY definida, exige o cabeçalho X-Api-Key.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError, createHttpServer, createRouter, readJson, sendJson, sendText } from './http.js';
import { STATUS } from './proposals.js';
import { VARIABLES } from './shared/render.js';
import { proposalPdf } from './pdf.js';

const digest = (s) => createHash('sha256').update(String(s)).digest();
const fileName = (doc) => `proposta-${doc.number}-v${doc.version}.pdf`;

export function createProposalsServer({ proposals, apiKey = '', publicBaseUrl = null, staticDir = null, corsOrigins = [], rateLimit = { limit: 300, windowMs: 60_000 }, now = () => new Date() }) {
  const expected = apiKey ? digest(apiKey) : null;
  const guard = (handler) => async (ctx) => {
    if (expected) {
      const given = ctx.req.headers['x-api-key'];
      if (!given) throw new HttpError(401, 'missing_key', 'Informe a chave de acesso (cabeçalho X-Api-Key).');
      if (!timingSafeEqual(digest(given), expected)) throw new HttpError(401, 'invalid_key', 'Chave de acesso inválida.');
    }
    return handler(ctx);
  };
  const linkFor = (token) => (publicBaseUrl && token ? `${publicBaseUrl.replace(/\/$/, '')}/proposta.html#${token}` : null);
  const pdf = async (res, id, token) => {
    const { doc, proposal, footer } = proposals.documentFor(id);
    const buf = await proposalPdf(doc, { status: proposal.status, acceptName: proposal.acceptName, decidedAt: proposal.decidedAt, contentHash: proposal.contentHash, publicUrl: linkFor(token), footer });
    sendText(res, 200, buf, 'application/pdf', { 'Content-Disposition': `inline; filename="${fileName(doc)}"`, 'Cache-Control': 'no-store' });
  };
  const idByToken = (token) => {
    proposals.publicView(token); // 404 se não existir
    return proposals.db.prepare('SELECT id FROM proposals WHERE token = ?').get(token).id;
  };
  const router = createRouter()
    // ───── cliente
    .get('/api/publico/:token', ({ res, params, query }) => sendJson(res, 200, proposals.publicView(params.token, { countView: query.get('visita') === '1' })))
    .get('/api/publico/:token/pdf', async ({ res, params }) => pdf(res, idByToken(params.token), params.token))
    .post('/api/publico/:token/aceite', async ({ req, res, params }) => sendJson(res, 200, proposals.accept(params.token, await readJson(req))))
    .post('/api/publico/:token/recusa', async ({ req, res, params }) => sendJson(res, 200, proposals.decline(params.token, await readJson(req))))
    // ───── painel
    .get('/api/config', guard(({ res }) => sendJson(res, 200, { statuses: STATUS, variables: VARIABLES, company: proposals.company(), templates: proposals.templates(), today: proposals.today(), publicBaseUrl })))
    .put('/api/empresa', guard(async ({ req, res }) => sendJson(res, 200, proposals.saveCompany(await readJson(req)))))
    .post('/api/modelos', guard(async ({ req, res }) => sendJson(res, 201, proposals.saveTemplate(await readJson(req, { limit: 128 * 1024 })))))
    .put('/api/modelos/:id', guard(async ({ req, res, params }) => sendJson(res, 200, proposals.saveTemplate(await readJson(req, { limit: 128 * 1024 }), params.id))))
    .get('/api/resumo', guard(({ res }) => sendJson(res, 200, proposals.summary())))
    .get('/api/propostas', guard(({ res, query }) => sendJson(res, 200, proposals.list({ status: query.get('situacao') || undefined, q: query.get('q') || undefined }))))
    .post('/api/propostas', guard(async ({ req, res }) => sendJson(res, 201, proposals.create(await readJson(req, { limit: 128 * 1024 })))))
    .get('/api/propostas/:id', guard(({ res, params }) => sendJson(res, 200, proposals.detail(params.id))))
    .patch('/api/propostas/:id', guard(async ({ req, res, params }) => sendJson(res, 200, proposals.update(params.id, await readJson(req, { limit: 128 * 1024 })))))
    .delete('/api/propostas/:id', guard(({ res, params }) => sendJson(res, 200, proposals.remove(params.id))))
    .post('/api/propostas/:id/envio', guard(({ res, params }) => sendJson(res, 200, proposals.send(params.id))))
    .post('/api/propostas/:id/nova-versao', guard(({ res, params }) => sendJson(res, 201, proposals.newVersion(params.id))))
    .post('/api/propostas/:id/copia', guard(async ({ req, res, params }) => sendJson(res, 201, proposals.duplicate(params.id, await readJson(req)))))
    .get('/api/propostas/:id/verificacao', guard(({ res, params }) => sendJson(res, 200, proposals.verify(params.id))))
    .get('/api/propostas/:id/pdf', guard(async ({ res, params }) => {
      const d = proposals.detail(params.id);
      await pdf(res, d.id, d.token);
    }));
  return createHttpServer({ router, staticDir, corsOrigins, rateLimit, now });
}
