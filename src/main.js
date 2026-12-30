import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/instrument-sans/700.css';
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/600.css';
import './style.css';
import { $, $$, h, fill, toast } from './dom.js';
import { api, ApiError, showErrors, setKey } from './api.js';
import { documentView } from './doc.js';
import { formatMoney, moneyInput, parseMoney } from '../server/shared/money.js';
import { formatDate } from '../server/shared/dates.js';
import { renderProposal } from '../server/shared/render.js';

let config = null;
let current = null; // id aberto
let lastTextarea = null;
const when = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const field = (label, input, cls = '') => h('label', { class: `field ${cls}` }, label, input);
const badge = (p) => h('span', { class: `st st--${p.status}` }, p.statusLabel);

$('#keybar').addEventListener('submit', (e) => {
  e.preventDefault();
  setKey($('#key').value.trim());
  $('#keybar').hidden = true;
  start();
});
$('#new').addEventListener('click', () => renderNew());
$('#settings').addEventListener('click', () => renderSettings());
let qTimer;
$('#q').addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(loadList, 200);
});
$('#f-status').addEventListener('change', loadList);

// ───────────────────────────────────────── resumo e lista
async function loadKpis() {
  const s = await api('/resumo');
  const kpi = (l, v, sub) => h('div', { class: 'kpi' }, h('span', {}, l), h('b', {}, v), sub ? h('small', {}, sub) : null);
  fill($('#kpis'), kpi('Em aberto', formatMoney(s.openCents), `${s.counts.enviada} enviada(s)${s.notViewed ? ` · ${s.notViewed} não aberta(s)` : ''}`), kpi('Aceitas', formatMoney(s.acceptedCents), s.avgDaysToAccept === null ? null : `em ${String(s.avgDaysToAccept).replace('.', ',')} dia(s), em média`), kpi('Taxa de aceite', s.acceptRate === null ? '—' : `${s.acceptRate}%`, 'entre as respondidas'));
}
async function loadList() {
  const p = new URLSearchParams();
  if ($('#q').value.trim()) p.set('q', $('#q').value.trim());
  if ($('#f-status').value) p.set('situacao', $('#f-status').value);
  const list = await api(`/propostas?${p}`);
  fill(
    $('#list'),
    list.length
      ? list.map((x) =>
          h('li', {}, h('button', { type: 'button', class: `it${current === x.id ? ' is-on' : ''}`, dataset: { id: String(x.id) }, 'aria-current': current === x.id ? 'true' : null, onclick: () => open(x.id) },
            h('span', { class: 'it__top' }, h('span', { class: 'it__code' }, x.code), badge(x)),
            h('b', {}, x.clientCompany || x.clientName),
            h('span', { class: 'it__title' }, x.title),
            h('span', { class: 'it__foot' }, h('span', {}, formatMoney(x.totalCents)), h('span', {}, x.status === 'enviada' ? (x.views ? `aberta ${x.views}× · vence em ${x.daysLeft} d` : `não aberta · vence em ${x.daysLeft} d`) : x.status === 'aceita' ? `aceita em ${formatDate(x.decidedAt.slice(0, 10))}` : '')),
          )),
        )
      : h('li', { class: 'muted empty' }, 'Nenhuma proposta.'),
  );
}
async function refresh() {
  await Promise.all([loadKpis(), loadList()]);
}

// ───────────────────────────────────────── nova
function renderNew() {
  current = null;
  $$('.it.is-on').forEach((n) => n.classList.remove('is-on'));
  const f = h(
    'form',
    { class: 'card newf', novalidate: true },
    h('h1', {}, 'Nova proposta'),
    h('fieldset', { class: 'tpls' }, h('legend', {}, 'Começar de'), [...config.templates.map((t) => [String(t.id), t.name, `${t.sections.length} seções · ${formatMoney(t.items.reduce((s, i) => s + i.quantity * i.unitCents, 0))}`]), ['', 'Em branco', 'só uma apresentação']].map(([id, name, sub], i) => h('label', {}, h('input', { type: 'radio', name: 'templateId', value: id, checked: i === 0 }), h('b', {}, name), h('small', {}, sub)))),
    h('div', { class: 'grid2' }, field('Nome do contato', h('input', { name: 'clientName' })), field('Empresa do cliente (opcional)', h('input', { name: 'clientCompany' })), field('E-mail do contato (opcional)', h('input', { name: 'clientEmail', type: 'email' })), field('Título (opcional, o modelo sugere)', h('input', { name: 'title' }))),
    h('button', { class: 'btn' }, 'Criar rascunho'),
  );
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = f.elements;
    try {
      const body = { templateId: Number(v.templateId.value) || null, clientName: v.clientName.value, clientCompany: v.clientCompany.value, clientEmail: v.clientEmail.value };
      if (v.title.value.trim()) body.title = v.title.value;
      else if (!body.templateId) body.title = 'Proposta comercial';
      const p = await api('/propostas', { method: 'POST', body });
      toast(`${p.code} criada como rascunho.`);
      await refresh();
      open(p.id);
    } catch (err) {
      showErrors(f, err);
    }
  });
  fill($('#main'), f);
  f.elements.clientName.focus();
}

// ───────────────────────────────────────── abrir
async function open(id) {
  try {
    const p = await api(`/propostas/${id}`);
    current = p.id;
    $$('.it').forEach((n) => n.classList.toggle('is-on', n.dataset.id === String(p.id)));
    if (p.editable) renderEditor(p);
    else renderSent(p);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) toast(err.message);
  }
}
const linkOf = (p) => p.publicUrl ?? `${location.origin}/proposta.html#${p.token}`;
function toolbar(p, extra = []) {
  return h('div', { class: 'tools' },
    h('div', { class: 'tools__id' }, h('span', { class: 'it__code' }, p.code), badge(p), p.versions.length > 1 ? h('span', { class: 'vers' }, 'versões: ', p.versions.map((v, i) => [i ? ' · ' : '', v.id === p.id ? h('b', {}, `v${v.version}`) : h('button', { type: 'button', class: 'linkbtn', onclick: () => open(v.id) }, `v${v.version}`)])) : null),
    h('div', { class: 'tools__btns' }, extra, h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: () => openPdf(p) }, 'PDF'), h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: () => duplicate(p) }, 'Duplicar')),
  );
}
async function openPdf(p) {
  try {
    const res = await api(`/propostas/${p.id}/pdf`, { raw: true });
    const url = URL.createObjectURL(await res.blob());
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    toast(err.message);
  }
}
async function duplicate(p) {
  try {
    const n = await api(`/propostas/${p.id}/copia`, { method: 'POST', body: {} });
    toast(`Cópia criada: ${n.code} (rascunho).`);
    await refresh();
    open(n.id);
  } catch (err) {
    toast(err.message);
  }
}

// ───── enviada / aceita / recusada: só leitura
function renderSent(p) {
  const actions = [];
  if (['enviada', 'recusada', 'vencida'].includes(p.status) && p.versions.at(-1).id === p.id) actions.push(h('button', { type: 'button', class: 'btn btn--sm', onclick: async () => {
        try {
          const n = await api(`/propostas/${p.id}/nova-versao`, { method: 'POST' });
          toast(`v${n.version} criada como rascunho. A anterior continua no histórico.`);
          await refresh();
          open(n.id);
        } catch (err) {
          toast(err.message);
        }
      } }, 'Nova versão'));
  const info = h('div', { class: 'card info' });
  const rows = [
    ['Enviada em', when(p.sentAt)],
    ['Aberta pelo cliente', p.views ? `${p.views} vez(es) · primeira em ${when(p.firstViewedAt)} · última em ${when(p.lastViewedAt)}` : 'ainda não'],
    ['Validade', `${formatDate(p.validUntil)}${p.status === 'enviada' ? ` (${p.daysLeft === 0 ? 'vence hoje' : `faltam ${p.daysLeft} dia(s)`})` : ''}`],
  ];
  if (p.status === 'aceita') rows.push(['Aceita por', `${p.acceptName} <${p.acceptEmail}> em ${when(p.decidedAt)}`], ['Impressão digital', h('code', { class: 'hash' }, p.contentHash)]);
  if (p.status === 'recusada') rows.push(['Recusada em', `${when(p.decidedAt)}${p.declineReason ? ` — “${p.declineReason}”` : ''}`]);
  fill(info, h('dl', { class: 'dl' }, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
  if (p.status === 'enviada') info.append(h('div', { class: 'linkbox' }, h('input', { readonly: true, value: linkOf(p), 'aria-label': 'Link da proposta', onfocus: (e) => e.target.select() }), h('button', { type: 'button', class: 'btn btn--sm', onclick: () => navigator.clipboard?.writeText(linkOf(p)).then(() => toast('Link copiado. Mande para o cliente.'), () => toast('Copie o link do campo.')) }, 'Copiar link')), p.clientEmail ? h('a', { class: 'small', href: `mailto:${p.clientEmail}?subject=${encodeURIComponent(`Proposta: ${p.document.title}`)}&body=${encodeURIComponent(`Olá, ${p.clientName}!\n\nSegue a proposta "${p.document.title}":\n${linkOf(p)}\n\nPor ele você lê, baixa o PDF e aceita on-line.`)}` }, 'Escrever e-mail com o link') : null);
  if (p.status === 'aceita') info.append(h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: async () => {
        const v = await api(`/propostas/${p.id}/verificacao`).catch((e) => toast(e.message));
        if (v) toast(v.intact ? 'Conferido: o conteúdo é o mesmo que o cliente aceitou.' : 'Atenção: o conteúdo não bate com o que foi aceito.');
      } }, 'Conferir integridade'));
  fill($('#main'), toolbar(p, actions), info, h('div', { class: 'paper' }, documentView(p.document)));
}

// ───── rascunho: editor com prévia ao vivo
function renderEditor(p) {
  const state = { title: p.title, clientName: p.clientName, clientCompany: p.clientCompany ?? '', clientEmail: p.clientEmail ?? '', validUntil: p.validUntil, sections: structuredClone(p.sections), items: structuredClone(p.items), timeline: structuredClone(p.timeline), paymentTerms: p.paymentTerms };
  const preview = h('div', { class: 'paper' });
  const warn = h('p', { class: 'warn', hidden: true });
  const total = h('b', {});
  let dirty = false;
  const update = () => {
    dirty = true;
    const doc = renderProposal({ ...state, number: p.number, version: p.version, date: config.today }, config.company);
    fill(preview, documentView(doc));
    total.textContent = formatMoney(doc.totalCents);
    warn.hidden = !doc.unknown.length;
    warn.textContent = doc.unknown.length ? `Variáveis desconhecidas: ${doc.unknown.map((u) => `{{${u}}}`).join(', ')}. Corrija antes de enviar.` : '';
  };
  const bind = (input, key, obj = state) => {
    input.addEventListener('input', () => {
      obj[key] = input.value;
      update();
    });
    if (input.tagName === 'TEXTAREA') input.addEventListener('focus', () => (lastTextarea = input));
    return input;
  };
  const sections = h('ol', { class: 'secs' });
  const drawSections = () =>
    fill(
      sections,
      state.sections.map((s, i) =>
        h('li', { class: 'sec' },
          h('div', { class: 'sec__head' }, h('label', { class: 'field grow' }, h('span', { class: 'sr-only' }, `Título da seção ${i + 1}`), bind(h('input', { name: `sections.${i}.title`, value: s.title, class: 'sec__title' }), 'title', s)), h('button', { type: 'button', class: 'icon', 'aria-label': 'Subir seção', disabled: i === 0, onclick: () => (([state.sections[i - 1], state.sections[i]] = [state.sections[i], state.sections[i - 1]]), drawSections(), update()) }, '↑'), h('button', { type: 'button', class: 'icon', 'aria-label': 'Descer seção', disabled: i === state.sections.length - 1, onclick: () => (([state.sections[i + 1], state.sections[i]] = [state.sections[i], state.sections[i + 1]]), drawSections(), update()) }, '↓'), h('button', { type: 'button', class: 'icon', 'aria-label': 'Remover seção', onclick: () => (state.sections.splice(i, 1), drawSections(), update()) }, '×')),
          h('label', { class: 'field' }, h('span', { class: 'sr-only' }, `Texto da seção ${i + 1}`), bind(h('textarea', { name: `sections.${i}.body`, rows: String(Math.min(10, Math.max(3, s.body.split('\n').length + 1))) }, s.body), 'body', s)),
        ),
      ),
    );
  const items = h('tbody', {});
  const drawItems = () =>
    fill(items, state.items.map((it, i) => {
      const unit = h('input', { name: `items.${i}.unitCents`, value: moneyInput(it.unitCents), inputmode: 'decimal', 'aria-label': 'Valor unitário' });
      unit.addEventListener('input', () => {
        it.unitCents = parseMoney(unit.value) ?? -1;
        update();
      });
      const qty = h('input', { name: `items.${i}.quantity`, type: 'number', min: '1', value: String(it.quantity), 'aria-label': 'Quantidade' });
      qty.addEventListener('input', () => {
        it.quantity = Number(qty.value);
        update();
      });
      return h('tr', {}, h('td', {}, bind(h('input', { name: `items.${i}.description`, value: it.description, 'aria-label': 'Descrição' }), 'description', it)), h('td', { class: 'w-q' }, qty), h('td', { class: 'w-u' }, unit), h('td', {}, h('button', { type: 'button', class: 'icon', 'aria-label': 'Remover item', onclick: () => (state.items.splice(i, 1), drawItems(), update()) }, '×')));
    }));
  const tl = h('tbody', {});
  const drawTl = () =>
    fill(tl, state.timeline.map((t, i) => {
      const w = h('input', { name: `timeline.${i}.weeks`, type: 'number', min: '1', value: String(t.weeks), 'aria-label': 'Semanas' });
      w.addEventListener('input', () => {
        t.weeks = Number(w.value);
        update();
      });
      return h('tr', {}, h('td', {}, bind(h('input', { name: `timeline.${i}.phase`, value: t.phase, 'aria-label': 'Etapa' }), 'phase', t)), h('td', { class: 'w-q' }, w), h('td', {}, h('button', { type: 'button', class: 'icon', 'aria-label': 'Remover etapa', onclick: () => (state.timeline.splice(i, 1), drawTl(), update()) }, '×')));
    }));
  const vars = h('div', { class: 'vars', role: 'group', 'aria-label': 'Variáveis' }, h('span', {}, 'Inserir:'), Object.entries(config.variables).map(([k, label]) => h('button', { type: 'button', class: 'chip', title: label, onclick: () => insertVar(k) }, `{{${k}}}`)));
  const insertVar = (k) => {
    const ta = lastTextarea && document.contains(lastTextarea) ? lastTextarea : $('textarea', form);
    const tag = `{{${k}}}`;
    const s = ta.selectionStart ?? ta.value.length;
    ta.value = ta.value.slice(0, s) + tag + ta.value.slice(ta.selectionEnd ?? s);
    ta.dispatchEvent(new Event('input'));
    ta.focus();
    ta.setSelectionRange(s + tag.length, s + tag.length);
  };
  const form = h(
    'form',
    { class: 'editor', novalidate: true },
    h('div', { class: 'grid2' }, field('Título', bind(h('input', { name: 'title', value: state.title }), 'title'), 'span2'), field('Nome do contato', bind(h('input', { name: 'clientName', value: state.clientName }), 'clientName')), field('Empresa do cliente', bind(h('input', { name: 'clientCompany', value: state.clientCompany }), 'clientCompany')), field('E-mail do contato', bind(h('input', { name: 'clientEmail', type: 'email', value: state.clientEmail }), 'clientEmail')), field('Válida até', bind(h('input', { name: 'validUntil', type: 'date', value: state.validUntil, min: config.today }), 'validUntil'))),
    h('h2', {}, 'Texto'),
    vars,
    h('p', { class: 'hint' }, 'Linha começando com "- " vira lista; **assim** fica em negrito. Linha em branco separa parágrafos.'),
    sections,
    h('button', { type: 'button', class: 'linkbtn', onclick: () => (state.sections.push({ title: 'Nova seção', body: '' }), drawSections(), update()) }, '+ seção'),
    h('h2', {}, 'Investimento ', total),
    h('table', { class: 'etbl', 'data-field': 'items' }, h('thead', {}, h('tr', {}, h('th', {}, 'Descrição'), h('th', {}, 'Qtd.'), h('th', {}, 'Valor (R$)'), h('th', {}))), items),
    h('button', { type: 'button', class: 'linkbtn', onclick: () => (state.items.push({ description: '', quantity: 1, unitCents: 0 }), drawItems(), update()) }, '+ item'),
    field('Condições de pagamento', bind(h('textarea', { name: 'paymentTerms', rows: '2' }, state.paymentTerms), 'paymentTerms')),
    h('h2', {}, 'Cronograma'),
    h('table', { class: 'etbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Etapa'), h('th', {}, 'Semanas'), h('th', {}))), tl),
    h('button', { type: 'button', class: 'linkbtn', onclick: () => (state.timeline.push({ phase: '', weeks: 1 }), drawTl(), update()) }, '+ etapa'),
  );
  const save = async ({ quiet = false } = {}) => {
    try {
      const r = await api(`/propostas/${p.id}`, { method: 'PATCH', body: state });
      dirty = false;
      if (!quiet) toast('Rascunho salvo.');
      loadList();
      return r;
    } catch (err) {
      showErrors(form, err);
      return null;
    }
  };
  const actions = [
    h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: () => save() }, 'Salvar'),
    h('button', { type: 'button', class: 'btn btn--sm', id: 'send', onclick: async () => {
        if (!(await save({ quiet: true }))) return;
        try {
          const s = await api(`/propostas/${p.id}/envio`, { method: 'POST' });
          await navigator.clipboard?.writeText(linkOf(s)).catch(() => {});
          toast('Proposta enviada: link copiado. Mande para o cliente.');
          await refresh();
          open(s.id);
        } catch (err) {
          toast(err.details?.problems ? `${err.message} ${err.details.problems.join(' ')}` : err.message);
        }
      } }, 'Enviar (gerar link)'),
    h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: (e) => {
        const box = h('form', { class: 'tplf', novalidate: true }, h('label', { class: 'field' }, h('span', { class: 'sr-only' }, 'Nome do modelo'), h('input', { name: 'name', placeholder: 'nome do modelo' })), h('button', { class: 'btn btn--sm' }, 'Salvar modelo'));
        box.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            const t = await api('/modelos', { method: 'POST', body: { ...state, name: box.elements.name.value, validityDays: 15 } });
            config.templates.push(t);
            toast(`Modelo "${t.name}" salvo. Ele aparece em "Nova proposta".`);
            box.replaceWith(e.target);
          } catch (err) {
            showErrors(box, err);
          }
        });
        e.target.replaceWith(box);
        box.elements.name.focus();
      } }, 'Salvar como modelo'),
    h('button', { type: 'button', class: 'btn btn--danger btn--sm', onclick: async (e) => {
        if (e.currentTarget.dataset.armed !== '1') return ((e.currentTarget.dataset.armed = '1'), (e.currentTarget.textContent = 'Confirmar exclusão'));
        await api(`/propostas/${p.id}`, { method: 'DELETE' }).catch((x) => toast(x.message));
        toast('Rascunho excluído.');
        current = null;
        await refresh();
        fill($('#main'), h('p', { class: 'muted empty' }, 'Escolha uma proposta na lista.'));
      } }, 'Excluir'),
  ];
  fill($('#main'), toolbar(p, actions), warn, h('div', { class: 'split' }, h('div', { class: 'card' }, form), h('div', { class: 'previewcol' }, h('p', { class: 'hint' }, 'Prévia: é assim que o cliente vai ver.'), preview)));
  drawSections();
  drawItems();
  drawTl();
  update();
  dirty = false;
  window.onbeforeunload = () => (dirty ? true : undefined);
}

// ───────────────────────────────────────── empresa e modelos
function renderSettings() {
  current = null;
  $$('.it.is-on').forEach((n) => n.classList.remove('is-on'));
  const c = config.company;
  const f = h('form', { class: 'card', novalidate: true }, h('h1', {}, 'Sua empresa'), h('div', { class: 'grid2' }, field('Nome', h('input', { name: 'name', value: c.name })), field('CNPJ (opcional)', h('input', { name: 'document', value: c.document })), field('Contato (e-mail, telefone)', h('input', { name: 'contact', value: c.contact }), 'span2'), field('Rodapé do PDF', h('input', { name: 'footer', value: c.footer }), 'span2')), h('button', { class: 'btn' }, 'Salvar'));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      config.company = await api('/empresa', { method: 'PUT', body: Object.fromEntries(['name', 'document', 'contact', 'footer'].map((k) => [k, f.elements[k].value])) });
      toast('Dados da empresa salvos.');
    } catch (err) {
      showErrors(f, err);
    }
  });
  fill(
    $('#main'),
    f,
    h('section', { class: 'card' }, h('h2', {}, 'Modelos'), h('ul', { class: 'tlist' }, config.templates.map((t) => h('li', {}, h('b', {}, t.name), h('span', {}, `${t.sections.length} seções · ${t.items.length} itens · validade de ${t.validityDays} dias`)))), h('p', { class: 'hint' }, 'Para criar um modelo, monte uma proposta do jeito que gosta e use "Salvar como modelo" no rascunho.')),
    h('section', { class: 'card' }, h('h2', {}, 'Variáveis'), h('dl', { class: 'dl' }, Object.entries(config.variables).map(([k, l]) => [h('dt', {}, h('code', {}, `{{${k}}}`)), h('dd', {}, l)]))),
  );
}

// ───────────────────────────────────────── início
async function start() {
  try {
    config = await api('/config');
    fill($('#f-status'), h('option', { value: '' }, 'Todas as situações'), Object.entries(config.statuses).filter(([k]) => k !== 'substituida').map(([k, l]) => h('option', { value: k }, l)));
    await refresh();
    const first = $('#list .it');
    if (first) await open(Number(first.dataset.id));
    else renderNew();
    document.body.dataset.state = 'pronto';
  } catch (err) {
    document.body.dataset.state = 'erro';
    if (err.status !== 401) toast(`Servidor indisponível: ${err.message}`);
  }
}
start();
