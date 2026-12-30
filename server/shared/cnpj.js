/**
 * Origem: cnpj-validator (#6 do portfólio): CNPJ numérico e alfanumérico (Receita Federal, a partir de julho de 2026).
 * Validação, formatação e geração de CNPJ, nos formatos numérico e alfanumérico.
 *
 * Formato (Receita Federal): AA.AAA.AAA/AAAA-DV
 *   - 12 primeiros caracteres: dígitos 0–9 ou letras maiúsculas A–Z
 *     (8 de raiz, que identifica a empresa, e 4 de ordem: 0001 = matriz)
 *   - 2 últimos: dígitos verificadores, sempre numéricos
 *
 * Cálculo do DV (módulo 11), igual para os dois formatos:
 *   - cada caractere vale (código ASCII − 48): '0'…'9' → 0…9, 'A' → 17 … 'Z' → 42
 *   - pesos de 2 a 9, da direita para a esquerda, recomeçando em 2 após o 9
 *   - resto = soma % 11; DV = resto < 2 ? 0 : 11 − resto
 *
 * Por isso, todo CNPJ numérico existente continua válido com o mesmo algoritmo.
 */

export const REASONS = {
  empty: 'Informe um CNPJ',
  chars: 'Use apenas letras, números, ponto, barra, hífen e espaço',
  length: 'Um CNPJ tem 14 caracteres',
  checkLetters: 'Os dois últimos caracteres (dígitos verificadores) devem ser números',
  repeated: 'Sequências de caracteres iguais não são CNPJs válidos',
  checkDigit: 'Dígitos verificadores não conferem',
};

const BASE_PATTERN = /^[0-9A-Z]{12}$/;
const FULL_PATTERN = /^[0-9A-Z]{12}[0-9]{2}$/;
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Remove a pontuação e converte letras para maiúsculas. */
export function normalize(input) {
  return String(input ?? '')
    .replace(/[\s./-]/g, '')
    .toUpperCase();
}

/** Valor de um caractere no cálculo do DV: código ASCII − 48. */
export function charValue(char) {
  if (!/^[0-9A-Z]$/.test(char)) throw new RangeError(`Caractere inválido para CNPJ: ${char}`);
  return char.charCodeAt(0) - 48;
}

/** Peso da posição `index` numa base de tamanho `length` (2…9 da direita para a esquerda). */
export function weightAt(index, length) {
  return 2 + ((length - 1 - index) % 8);
}

/**
 * Calcula um dígito verificador e devolve os passos.
 * @param {string} base 12 caracteres (1º DV) ou 13 (2º DV)
 */
export function checkDigit(base) {
  if (!/^[0-9A-Z]{12,13}$/.test(base)) throw new RangeError('Base deve ter 12 ou 13 caracteres alfanuméricos');
  const terms = [...base].map((char, index) => {
    const value = charValue(char);
    const weight = weightAt(index, base.length);
    return { char, ascii: char.charCodeAt(0), value, weight, product: value * weight };
  });
  const sum = terms.reduce((total, term) => total + term.product, 0);
  const remainder = sum % 11;
  return { terms, sum, remainder, result: remainder < 2 ? 0 : 11 - remainder };
}

export function computeCheckDigits(base12) {
  if (!BASE_PATTERN.test(base12)) throw new RangeError('A base deve ter 12 caracteres (0–9, A–Z)');
  const first = checkDigit(base12);
  const second = checkDigit(base12 + first.result);
  return { first, second, digits: `${first.result}${second.result}` };
}

export function format(cnpj) {
  const clean = normalize(cnpj);
  if (!FULL_PATTERN.test(clean)) throw new RangeError('O CNPJ deve ter 12 caracteres alfanuméricos e 2 dígitos');
  return clean.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
}

/** Máscara progressiva para digitação: aceita letras só nas 12 primeiras posições. */
export function mask(input) {
  const chars = [];
  for (const char of normalize(input).replace(/[^0-9A-Z]/g, '')) {
    if (chars.length >= 14) break;
    if (chars.length >= 12 && !/\d/.test(char)) continue;
    chars.push(char);
  }
  const value = chars.join('');
  const parts = [value.slice(0, 2), value.slice(2, 5), value.slice(5, 8)].filter(Boolean).join('.');
  const order = value.slice(8, 12);
  const check = value.slice(12, 14);
  return parts + (order ? `/${order}` : '') + (check ? `-${check}` : '');
}

/** Descreve a ordem do estabelecimento: 0001 é a matriz; as demais, filiais. */
export function describeOrder(order) {
  if (order === '0001') return { headquarters: true, label: 'Matriz' };
  const number = /^\d{4}$/.test(order) ? Number(order) : null;
  return { headquarters: false, label: number ? `Filial nº ${number}` : `Filial (ordem ${order})` };
}

/**
 * Valida um CNPJ e devolve um relatório completo.
 */
export function validate(input) {
  const raw = String(input ?? '').trim();
  const value = normalize(raw);
  const base = {
    valid: false,
    normalized: value,
    formatted: null,
    kind: null,
    root: null,
    order: null,
    establishment: null,
    calculation: null,
    expected: null,
  };

  if (raw === '') return { ...base, reason: REASONS.empty };
  if (!/^[0-9A-Za-z\s./-]+$/.test(raw)) return { ...base, reason: REASONS.chars };
  if (value.length !== 14) return { ...base, reason: `${REASONS.length} (encontrados ${value.length})` };
  if (!/^\d{2}$/.test(value.slice(12))) return { ...base, reason: REASONS.checkLetters };

  const root = value.slice(0, 8);
  const order = value.slice(8, 12);
  const calculation = computeCheckDigits(value.slice(0, 12));
  const details = {
    ...base,
    formatted: format(value),
    kind: /^\d{14}$/.test(value) ? 'numeric' : 'alphanumeric',
    root,
    order,
    establishment: describeOrder(order),
    calculation,
    expected: calculation.digits,
  };

  if (/^(.)\1{13}$/.test(value)) return { ...details, reason: REASONS.repeated };
  if (value.slice(12) !== calculation.digits) {
    return { ...details, reason: `${REASONS.checkDigit}: esperado ${calculation.digits}, informado ${value.slice(12)}` };
  }
  return { ...details, valid: true, reason: null };
}

export function isValid(input) {
  return validate(input).valid;
}

function cryptoInt(max) {
  // Amostragem por rejeição: evita viés de módulo também para max = 36.
  const limit = 2 ** 32 - (2 ** 32 % max);
  const buffer = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(buffer);
  while (buffer[0] >= limit);
  return buffer[0] % max;
}

/**
 * Gera uma raiz (8 caracteres) e os CNPJs de uma matriz e suas filiais, para testes de software.
 * @param {{ alphanumeric?: boolean, branches?: number, formatted?: boolean, randomInt?: (max: number) => number }} options
 * @returns {string[]} matriz primeiro, depois filiais 0002, 0003…
 */
export function generateCompany({ alphanumeric = false, branches = 0, formatted = true, randomInt = cryptoInt } = {}) {
  if (!Number.isInteger(branches) || branches < 0 || branches > 50) {
    throw new RangeError('O número de filiais deve ser um inteiro entre 0 e 50');
  }
  const alphabet = alphanumeric ? ALPHABET : ALPHABET.slice(0, 10);

  let root;
  do {
    root = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
    // No modo alfanumérico, garante ao menos uma letra para o exemplo ser representativo.
  } while (/^(.)\1{7}$/.test(root) || (alphanumeric && !/[A-Z]/.test(root)));

  return Array.from({ length: branches + 1 }, (_, index) => {
    const base = root + String(index + 1).padStart(4, '0');
    const cnpj = base + computeCheckDigits(base).digits;
    return formatted ? format(cnpj) : cnpj;
  });
}
