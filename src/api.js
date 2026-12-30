/** Chamadas à API e exibição de erros, usadas pelo painel e pelo portal. */
import { $, $$, h, toast } from './dom.js';

let key = '';
try {
  key = sessionStorage.getItem('propostas:chave') ?? '';
} catch {
  /* sem armazenamento */
}
export function setKey(k) {
  key = k;
  try {
    sessionStorage.setItem('propostas:chave', k);
  } catch {
    /* ok */
  }
}
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Erro ${status}`);
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details ?? null;
  }
}
/** `agent` vai no cabeçalho X-Atendente (codificado, para nomes com acento). */
export async function api(path, { method = 'GET', body, raw, agent, publicRoute = false } = {}) {
  const headers = {};
  if (key && !publicRoute) headers['X-Api-Key'] = key;
  if (agent) headers['X-Atendente'] = encodeURIComponent(agent);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 401 && !publicRoute && $('#keybar')) {
    $('#keybar').hidden = false;
    $('#key-msg').textContent = key ? 'Chave recusada.' : 'Este painel exige chave de acesso.';
    $('#key').focus();
  }
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return raw ? res : res.json();
}
/** Erros 422 embaixo de cada campo; o resto vira aviso. */
export function showErrors(form, err) {
  $$('.field__err', form).forEach((n) => n.remove());
  $$('[aria-invalid]', form).forEach((n) => n.removeAttribute('aria-invalid'));
  if (err.status !== 422 || !err.details) return toast(err.message);
  let any = false;
  for (const [name, msg] of Object.entries(err.details)) {
    const input = form.elements[name];
    const host = input?.closest?.('label') ?? input?.[0]?.closest?.('fieldset');
    if (!host) continue;
    any = true;
    (input.setAttribute ? input : input[0]).setAttribute('aria-invalid', 'true');
    host.append(h('span', { class: 'field__err' }, msg));
  }
  if (!any) toast(Object.values(err.details).join(' '));
  form.querySelector('[aria-invalid]')?.focus();
}
