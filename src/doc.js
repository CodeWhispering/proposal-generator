/** Desenha o documento da proposta (o mesmo na prévia do painel e na página do cliente). */
import { h } from './dom.js';
import { formatMoney } from '../server/shared/money.js';
import { formatDate } from '../server/shared/dates.js';

const spans = (list) => list.map((s) => (s.bold ? h('strong', {}, s.text) : s.text));

export function documentView(doc) {
  const weeks = doc.totalWeeks;
  let acc = 0;
  return h(
    'article',
    { class: 'doc' },
    h('header', { class: 'doc__cover' },
      h('div', { class: 'doc__co' }, h('b', {}, doc.company.name || 'Sua empresa'), doc.company.document ? h('span', {}, `CNPJ ${doc.company.document}`) : null),
      h('span', { class: 'doc__num' }, doc.number ? `${doc.number} · versão ${doc.version}` : 'rascunho'),
      h('h1', {}, doc.title || 'Sem título'),
    ),
    h('dl', { class: 'doc__meta' },
      h('div', {}, h('dt', {}, 'Preparada para'), h('dd', {}, doc.client.company ? `${doc.client.name} — ${doc.client.company}` : doc.client.name || '—')),
      h('div', {}, h('dt', {}, 'Data'), h('dd', {}, formatDate(doc.date))),
      h('div', {}, h('dt', {}, 'Válida até'), h('dd', {}, formatDate(doc.validUntil))),
    ),
    doc.sections.map((s) => h('section', { class: 'doc__sec' }, h('h2', {}, s.title), s.blocks.map((b) => (b.type === 'p' ? h('p', {}, spans(b.lines[0])) : h('ul', {}, b.lines.map((l) => h('li', {}, spans(l)))))))),
    h(
      'section',
      { class: 'doc__sec' },
      h('h2', {}, 'Investimento'),
      doc.items.length
        ? h('table', { class: 'doc__tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Descrição'), h('th', { class: 'num' }, 'Qtd.'), h('th', { class: 'num' }, 'Unitário'), h('th', { class: 'num' }, 'Total'))), h('tbody', {}, doc.items.map((it) => h('tr', {}, h('td', {}, it.description), h('td', { class: 'num' }, String(it.quantity)), h('td', { class: 'num' }, formatMoney(it.unitCents)), h('td', { class: 'num' }, h('b', {}, formatMoney(it.totalCents)))))), h('tfoot', {}, h('tr', {}, h('td', { colspan: '3' }, 'Total'), h('td', { class: 'num' }, formatMoney(doc.totalCents)))))
        : h('p', { class: 'muted' }, 'Nenhum item ainda.'),
      doc.paymentTerms ? h('div', { class: 'doc__terms' }, h('h3', {}, 'Condições de pagamento'), doc.paymentTerms.split(/\n+/).map((l) => h('p', {}, l))) : null,
    ),
    doc.timeline.length
      ? h('section', { class: 'doc__sec' }, h('h2', {}, `Cronograma · ${weeks} semana${weeks === 1 ? '' : 's'}`), h('ol', { class: 'gantt', 'aria-label': doc.timeline.map((t) => `${t.phase}: ${t.weeks} semana(s)`).join('; ') }, doc.timeline.map((t) => {
          const left = (acc / weeks) * 100;
          acc += t.weeks;
          return h('li', {}, h('span', { class: 'gantt__l' }, t.phase), h('span', { class: 'gantt__track' }, h('i', { style: `left:${left}%;width:${(t.weeks / weeks) * 100}%` })), h('span', { class: 'gantt__w' }, `${t.weeks} sem.`));
        })))
      : null,
  );
}
