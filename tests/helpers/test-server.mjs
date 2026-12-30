// Sobe a API real (SQLite em memória) com os dados de exemplo para os testes de interface.
// "Agora" fixo: quinta-feira, 10/12/2026, 10h em Brasília.
process.emitWarning = () => {};
const { createProposals } = await import('../../server/proposals.js');
const { createProposalsServer } = await import('../../server/app.js');
const { seed } = await import('../../scripts/exemplos.mjs');

const BASE = Date.parse('2026-12-10T10:00:00-03:00');
const clock = { now: null };
const proposals = createProposals(':memory:', { now: () => clock.now ?? new Date(BASE) });
const ids = seed(proposals, clock, BASE);
const server = createProposalsServer({ proposals, rateLimit: { limit: 10_000, windowMs: 60_000 } });
server.listen(0, '127.0.0.1', () => console.log(`PORT=${server.address().port} OPEN=${proposals.detail(ids.open).token} ACCEPTED=${proposals.detail(ids.accepted).token}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
