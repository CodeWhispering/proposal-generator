// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawnTestServer } from './helpers/spawn-server.js';

const nodeFetch = globalThis.fetch;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const text = (el) => (typeof el === 'string' ? $(el) : el)?.textContent.replace(/\s+/g, ' ').trim();
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const v = fn();
      if (v) return v;
    } catch {}
    if (Date.now() > end) throw new Error('tempo esgotado');
    await new Promise((r) => setTimeout(r, 15));
  }
};
const submit = (form) => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
const type = (el, v) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const button = (label, root = document) => $$('button', root).find((b) => text(b) === label);
const item = (name) => $$('#list .it').find((b) => text(b).includes(name));
let server, env;
beforeAll(async () => {
  server = await spawnTestServer(path.resolve(__dirname, 'helpers/test-server.mjs'));
  env = Object.fromEntries(server.output.trim().split(' ').map((kv) => kv.split('=')));
  globalThis.fetch = (u, o) => nodeFetch(server.base + u, o);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true });
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  globalThis.fetch = nodeFetch;
  await server?.stop();
});

describe('painel', () => {
  beforeAll(async () => {
    document.documentElement.innerHTML = readFileSync(path.resolve(__dirname, '../index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
    await import('../src/main.js');
    await until(() => document.body.dataset.state === 'pronto');
  });
  it('lista com situação, valor e visualizações; títulos com variáveis trocadas', () => {
    expect($$('#list .it').length).toBe(7);
    expect(text(item('Clínica Vida Plena'))).toContain('Site institucional para Clínica Vida Plena');
    expect(text(item('Clínica Vida Plena'))).toContain('aberta 2×');
    expect($$('.kpi b').map(text)).toEqual(['R$ 17.230,00', 'R$ 5.100,00', '50%']);
  });
  it('editor do rascunho: prévia ao vivo, aviso de variável desconhecida e total', async () => {
    item('Marina Duarte').click();
    const f = await until(() => $('.editor'));
    type(f.elements['sections.0.body'], 'Olá, {{cliente}}! {{inexistente}}');
    expect(text('.paper .doc__sec p')).toBe('Olá, Marina Duarte! {{inexistente}}');
    expect(text('.warn')).toBe('Variáveis desconhecidas: {{inexistente}}. Corrija antes de enviar.');
    type(f.elements['sections.0.body'], 'Olá, {{cliente}}! Entrega em {{prazo}}.');
    expect(text('.paper .doc__sec p')).toBe('Olá, Marina Duarte! Entrega em 2 semanas.');
    button('+ item', f).click();
    const rows = $$('tbody tr', $('.etbl', f));
    type($('input[name="items.1.description"]', f), 'Configuração do domínio');
    type($('input[name="items.1.unitCents"]', f), '350,00');
    expect(text('.editor h2 b')).toBe('R$ 2.750,00');
    expect(rows.length).toBe(2);
    expect(text('.doc__tbl tfoot')).toContain('R$ 2.750,00');
  });
  it('insere variável onde está o cursor', () => {
    const ta = $('textarea[name="sections.1.body"]');
    ta.dispatchEvent(new Event('focus'));
    ta.setSelectionRange(0, 0);
    button('{{empresa}}').click();
    expect(ta.value.startsWith('{{empresa}}')).toBe(true);
  });
  it('salva e envia: vira só leitura com link', async () => {
    button('Enviar (gerar link)').click();
    await until(() => text('#toast').startsWith('Proposta enviada'));
    await until(() => $('.info .linkbox'));
    expect(text('.tools .st')).toBe('Enviada');
    expect($('.linkbox input').value).toMatch(/\/proposta\.html#[\w-]{32}$/);
    expect($('.editor')).toBeNull();
  });
  it('nova versão de uma proposta enviada', async () => {
    item('Auto Center Pereira').click();
    await until(() => button('Nova versão'));
    button('Nova versão').click();
    await until(() => $('.editor') && text('.tools__id .it__code').endsWith('v2'));
    expect(text('.vers')).toBe('versões: v1 · v2');
  });
});

describe('página do cliente', () => {
  beforeAll(async () => {
    document.documentElement.innerHTML = readFileSync(path.resolve(__dirname, '../proposta.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
    location.hash = env.OPEN;
    await import('../src/proposta.js');
    await until(() => document.body.dataset.state === 'pronto');
  });
  it('documento e aceite com nome do contato', async () => {
    expect(text('.doc__cover h1')).toBe('Site institucional para Clínica Vida Plena');
    const f = $('.acceptf');
    submit(f);
    await until(() => f.querySelectorAll('[aria-invalid]').length === 3);
    f.elements.name.value = 'luciana prado';
    f.elements.email.value = 'luciana@vidaplena.exemplo';
    f.elements.agree.checked = true;
    submit(f);
    await until(() => $('.decision--ok'));
    expect(text('.decision--ok h2')).toBe('✓ Proposta aceita');
    expect(text('.decision--ok .hash')).toMatch(/^[0-9a-f]{64}$/);
    expect(text('.stamp')).toBe('Aceita');
  });
  it('proposta já aceita mostra o aceite', async () => {
    location.hash = env.ACCEPTED;
    await until(() => text('.doc__cover h1') === 'Site institucional para Padaria Estrela' && $('.decision--ok'));
    expect(text('.decision--ok p')).toMatch(/^Aceita por Fernanda Costa em/);
  });
});
