// Demonstração: banco em memória com empresa, modelos e propostas de exemplo. npm run build && npm run demo
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const emitWarning = process.emitWarning;
process.emitWarning = (w, ...a) => (String(w).includes('SQLite') ? undefined : emitWarning.call(process, w, ...a));
const { createProposals } = await import('../server/proposals.js');
const { createProposalsServer } = await import('../server/app.js');
const { seed } = await import('./exemplos.mjs');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--porta');
const port = Number(i >= 0 ? process.argv[i + 1] : 3041);
const clock = { now: null };
const proposals = createProposals(':memory:', { now: () => clock.now ?? new Date() });
const ids = seed(proposals, clock);
const dist = resolve(root, 'dist');
const server = createProposalsServer({ proposals, staticDir: existsSync(dist) ? dist : null, rateLimit: { limit: 3000, windowMs: 60_000 } });
const tokens = { open: proposals.detail(ids.open).token, accepted: proposals.detail(ids.accepted).token };
server.listen(port, '127.0.0.1', () => {
  console.log(`Demonstração em http://127.0.0.1:${port} (painel) — dados de exemplo, apagados ao sair`);
  console.log(`Proposta aberta para aceite: http://127.0.0.1:${port}/proposta.html#${tokens.open}`);
  process.send?.({ ready: true, port, tokens });
});
const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
