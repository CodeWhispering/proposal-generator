import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/instrument-sans/700.css';
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/600.css';
import './style.css';
import { $, h, fill, toast } from './dom.js';
import { api, showErrors } from './api.js';
import { documentView } from './doc.js';
import { formatMoney } from '../server/shared/money.js';
import { formatDate } from '../server/shared/dates.js';

const token = () => decodeURIComponent(location.hash.slice(1));
const P = (path, opts = {}) => api(`/publico/${encodeURIComponent(token())}${path}`, { ...opts, publicRoute: true });
let counted = false;

function decisionBox(p) {
  if (p.status === 'aceita')
    return h('section', { class: 'decision decision--ok', 'aria-live': 'polite' }, h('h2', {}, '✓ Proposta aceita'), h('p', {}, `Aceita por ${p.acceptName} em ${new Date(p.decidedAt).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' })}. Obrigado! Entraremos em contato para os próximos passos.`), h('p', { class: 'small' }, 'Código de verificação do conteúdo aceito: ', h('code', { class: 'hash' }, p.contentHash)));
  if (p.status === 'recusada') return h('section', { class: 'decision' }, h('h2', {}, 'Proposta recusada'), h('p', {}, `Recebemos sua resposta em ${formatDate(p.decidedAt.slice(0, 10))}.${p.declineReason ? ` Motivo: “${p.declineReason}”.` : ''} Obrigado pelo retorno.`));
  if (p.status === 'vencida') return h('section', { class: 'decision decision--warn' }, h('h2', {}, 'A validade desta proposta passou'), h('p', {}, 'Fale com a gente para receber uma versão atualizada.'));
  if (p.status === 'substituida') return h('section', { class: 'decision decision--warn' }, h('h2', {}, 'Existe uma versão mais nova desta proposta'), p.newerToken ? h('a', { class: 'btn', href: `#${p.newerToken}` }, 'Ver a versão atual') : null);
  const accept = h(
    'form',
    { class: 'acceptf', novalidate: true },
    h('h2', {}, 'Aceitar a proposta'),
    h('p', {}, `Total de ${formatMoney(p.totalCents)}, válida até ${formatDate(p.validUntil)}.`),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Seu nome, como está na proposta', h('input', { name: 'name', autocomplete: 'name' })), h('label', { class: 'field' }, 'Seu e-mail', h('input', { name: 'email', type: 'email', autocomplete: 'email' }))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'agree' }), h('span', {}, `Li e aceito a proposta ${p.number} (versão ${p.version}) nas condições descritas acima.`)),
    h('div', { class: 'row' }, h('button', { class: 'btn btn--big' }, 'Aceitar proposta'), h('button', { type: 'button', class: 'linkbtn', onclick: () => ((decline.hidden = false), decline.elements.reason.focus()) }, 'Não vou seguir com esta proposta')),
  );
  accept.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = accept.elements;
    try {
      render(await P('/aceite', { method: 'POST', body: { name: f.name.value, email: f.email.value, agree: f.agree.checked } }));
      toast('Proposta aceita. Obrigado!');
    } catch (err) {
      showErrors(accept, err);
    }
  });
  const decline = h('form', { class: 'declinef', novalidate: true, hidden: true }, h('label', { class: 'field' }, 'Quer contar o motivo? (opcional)', h('input', { name: 'reason', maxlength: '500' })), h('button', { class: 'btn btn--danger' }, 'Recusar proposta'));
  decline.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      render(await P('/recusa', { method: 'POST', body: { reason: decline.elements.reason.value } }));
    } catch (err) {
      showErrors(decline, err);
    }
  });
  return h('section', { class: 'decision' }, accept, decline);
}
function render(p) {
  document.title = `${p.title} · ${p.company.name}`;
  fill(
    $('#doc'),
    h('div', { class: 'pubbar' }, h('span', {}, h('b', {}, p.company.name), p.company.contact ? ` · ${p.company.contact}` : ''), h('a', { class: 'btn btn--ghost btn--sm', href: `/api/publico/${encodeURIComponent(token())}/pdf`, target: '_blank', rel: 'noopener' }, 'Baixar PDF')),
    p.status !== 'enviada' ? h('p', { class: `stamp stamp--${p.status}` }, p.statusLabel) : null,
    h('div', { class: 'paper paper--pub' }, documentView(p)),
    decisionBox(p),
  );
}
async function route() {
  if (location.hash.length < 2) {
    fill($('#doc'), h('div', { class: 'decision' }, h('h1', {}, 'Proposta comercial'), h('p', {}, 'Abra o link completo que você recebeu.')));
    document.body.dataset.state = 'pronto';
    return;
  }
  try {
    // conta a visita só uma vez por carregamento da página
    render(await P(counted ? '' : '?visita=1'));
    counted = true;
    document.body.dataset.state = 'pronto';
  } catch (err) {
    fill($('#doc'), h('div', { class: 'decision' }, h('h1', {}, 'Proposta não encontrada'), h('p', {}, err.message)));
    document.body.dataset.state = err.status === 404 ? 'pronto' : 'erro';
  }
}
window.addEventListener('hashchange', () => {
  counted = false;
  route();
});
route();
