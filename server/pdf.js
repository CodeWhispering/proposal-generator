/**
 * PDF da proposta (A4) com pdf-lib: capa com título e cliente, seções com parágrafos, listas e
 * negrito, investimento, condições, cronograma, situação (aceite com a impressão digital) e
 * rodapé com página X de Y. Usa as fontes padrão do PDF (codificação WinAnsi): acentos do
 * português funcionam; caracteres fora dela (emoji) viram "?".
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formatMoney } from './shared/money.js';
import { formatDate } from './shared/dates.js';

const A4 = [595.28, 841.89];
const M = 54;
const W = A4[0] - 2 * M;
const INK = rgb(0.12, 0.1, 0.16);
const MUTED = rgb(0.45, 0.42, 0.5);
const LINE = rgb(0.87, 0.85, 0.9);
const BRAND = rgb(0.29, 0.16, 0.42);
const ACCENT = rgb(0.85, 0.47, 0.29);

export async function proposalPdf(doc, { status, acceptName, decidedAt, contentHash, publicUrl, footer, timeZone = 'America/Sao_Paulo' }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.title} — ${doc.number} v${doc.version}`);
  pdf.setAuthor(doc.company.name);
  pdf.setCreator('Gerador de propostas comerciais');
  pdf.setProducer('pdf-lib');
  const F = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold), s: await pdf.embedFont(StandardFonts.TimesRoman), sb: await pdf.embedFont(StandardFonts.TimesRomanBold) };
  const ok = new Map();
  const clean = (s) =>
    [...String(s ?? '')]
      .map((ch) => {
        if (!ok.has(ch)) {
          try {
            F.r.encodeText(ch);
            ok.set(ch, true);
          } catch {
            ok.set(ch, false);
          }
        }
        return ok.get(ch) ? ch : '?';
      })
      .join('');
  const width = (s, size, f) => f.widthOfTextAtSize(clean(s), size);

  const pages = [];
  let page;
  let y;
  const newPage = () => {
    page = pdf.addPage(A4);
    pages.push(page);
    y = A4[1] - M;
  };
  const need = (h) => {
    if (y - h < M + 24) newPage();
  };
  const draw = (s, x, yy, size, f, color = INK) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  /** Quebra trechos com negrito em linhas que cabem em `max`. */
  function layout(spans, size, max, fonts = [F.r, F.b]) {
    const words = [];
    for (const sp of spans) for (const w of sp.text.split(/(\s+)/)) if (w) words.push({ w, bold: sp.bold });
    const lines = [];
    let line = [];
    let lw = 0;
    for (const t of words) {
      const f = t.bold ? fonts[1] : fonts[0];
      const ww = width(t.w, size, f);
      if (/^\s+$/.test(t.w)) {
        if (line.length) {
          line.push(t);
          lw += ww;
        }
        continue;
      }
      if (lw + ww > max && line.length) {
        while (line.length && /^\s+$/.test(line.at(-1).w)) line.pop();
        lines.push(line);
        line = [];
        lw = 0;
      }
      line.push(t);
      lw += ww;
    }
    if (line.length) lines.push(line);
    return lines;
  }
  function paragraph(spans, { size = 10.5, x = M, max = W, lead = 15.5, fonts = [F.r, F.b], color = INK } = {}) {
    for (const line of layout(spans, size, max, fonts)) {
      need(lead);
      let cx = x;
      for (const t of line) {
        const f = t.bold ? fonts[1] : fonts[0];
        draw(t.w, cx, y - size, size, f, color);
        cx += width(t.w, size, f);
      }
      y -= lead;
    }
  }
  const hr = (color = LINE) => page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.7, color });
  const heading = (s) => {
    need(46);
    y -= 14;
    page.drawRectangle({ x: M, y: y - 14, width: 3, height: 16, color: ACCENT });
    draw(s, M + 12, y - 12, 13, F.b, BRAND);
    y -= 28;
  };

  // capa (topo da primeira página)
  newPage();
  page.drawRectangle({ x: 0, y: A4[1] - 150, width: A4[0], height: 150, color: BRAND });
  draw(doc.company.name, M, A4[1] - 50, 11, F.b, rgb(1, 1, 1));
  if (doc.company.document) draw(`CNPJ ${doc.company.document}`, M, A4[1] - 65, 8.5, F.r, rgb(0.85, 0.82, 0.9));
  const code = `${doc.number} · versão ${doc.version}`;
  draw(code, A4[0] - M - width(code, 9, F.r), A4[1] - 50, 9, F.r, rgb(0.85, 0.82, 0.9));
  y = A4[1] - 92;
  for (const line of layout([{ text: doc.title, bold: false }], 22, W, [F.sb, F.sb]).slice(0, 2)) {
    draw(line.map((t) => t.w).join(''), M, y - 22, 22, F.sb, rgb(1, 1, 1));
    y -= 27;
  }
  y = A4[1] - 172;
  draw('PREPARADA PARA', M, y, 7.5, F.b, MUTED);
  draw('DATA', M + 300, y, 7.5, F.b, MUTED);
  draw('VÁLIDA ATÉ', M + 400, y, 7.5, F.b, MUTED);
  y -= 15;
  draw(doc.client.company ? `${doc.client.name} — ${doc.client.company}` : doc.client.name, M, y, 11, F.b);
  draw(formatDate(doc.date), M + 300, y, 11, F.r);
  draw(formatDate(doc.validUntil), M + 400, y, 11, F.r);
  y -= 22;
  hr();
  y -= 6;

  for (const s of doc.sections) {
    heading(s.title);
    for (const b of s.blocks) {
      if (b.type === 'p') paragraph(b.lines[0], { fonts: [F.s, F.sb], size: 11.5, lead: 16.5 });
      else
        for (const li of b.lines) {
          need(16);
          page.drawCircle({ x: M + 6, y: y - 7.5, size: 1.8, color: ACCENT });
          paragraph(li, { x: M + 16, max: W - 16, fonts: [F.s, F.sb], size: 11.5, lead: 16.5 });
        }
      y -= 6;
    }
  }

  // investimento: título, cabeçalho e ao menos duas linhas na mesma página
  need(110);
  heading('Investimento');
  const cols = [M, M + W - 210, M + W - 140, M + W];
  need(20);
  draw('DESCRIÇÃO', cols[0], y - 9, 7.5, F.b, MUTED);
  draw('QTD.', cols[1], y - 9, 7.5, F.b, MUTED);
  const r1 = 'UNITÁRIO';
  draw(r1, cols[2] + 60 - width(r1, 7.5, F.b), y - 9, 7.5, F.b, MUTED);
  draw('TOTAL', cols[3] - width('TOTAL', 7.5, F.b), y - 9, 7.5, F.b, MUTED);
  y -= 15;
  hr();
  for (const it of doc.items) {
    const lines = layout([{ text: it.description, bold: false }], 10, cols[1] - cols[0] - 10);
    need(lines.length * 13 + 10);
    y -= 5;
    const top = y;
    for (const l of lines) {
      draw(l.map((t) => t.w).join(''), cols[0], y - 10, 10, F.r);
      y -= 13;
    }
    draw(String(it.quantity), cols[1], top - 10, 10, F.r);
    const u = formatMoney(it.unitCents);
    draw(u, cols[2] + 60 - width(u, 10, F.r), top - 10, 10, F.r);
    const t = formatMoney(it.totalCents);
    draw(t, cols[3] - width(t, 10, F.b), top - 10, 10, F.b);
    y -= 4;
    hr();
  }
  need(34);
  y -= 10;
  page.drawRectangle({ x: M + W - 220, y: y - 24, width: 220, height: 28, color: rgb(0.96, 0.94, 0.98) });
  draw('Total', M + W - 210, y - 15, 11, F.b, BRAND);
  const tot = formatMoney(doc.totalCents);
  draw(tot, M + W - 10 - width(tot, 13, F.b), y - 16, 13, F.b, BRAND);
  y -= 36;
  if (doc.paymentTerms) {
    need(20);
    draw('CONDIÇÕES DE PAGAMENTO', M, y - 8, 7.5, F.b, MUTED);
    y -= 14;
    for (const b of String(doc.paymentTerms).split(/\n+/)) paragraph([{ text: b, bold: false }], { size: 10 });
  }

  if (doc.timeline.length) {
    heading(`Cronograma · ${doc.totalWeeks} semana${doc.totalWeeks === 1 ? '' : 's'}`);
    let acc = 0;
    const bar = W - 230;
    for (const t of doc.timeline) {
      need(20);
      draw(t.phase, M, y - 10, 10, F.r);
      page.drawRectangle({ x: M + 200 + (acc / doc.totalWeeks) * bar, y: y - 12, width: Math.max(4, (t.weeks / doc.totalWeeks) * bar), height: 10, color: ACCENT });
      acc += t.weeks;
      const w = `${t.weeks} sem.`;
      draw(w, M + W - width(w, 9, F.r), y - 10, 9, F.r, MUTED);
      y -= 20;
    }
  }

  // situação
  need(80);
  y -= 16;
  hr(BRAND);
  y -= 18;
  if (status === 'aceita') {
    draw('PROPOSTA ACEITA', M, y, 10, F.b, rgb(0.08, 0.5, 0.24));
    y -= 15;
    paragraph([{ text: `Aceita por ${acceptName} em ${new Date(decidedAt).toLocaleString('pt-BR', { timeZone })}.`, bold: false }], { size: 9.5 });
    paragraph([{ text: 'Impressão digital do conteúdo aceito (SHA-256): ', bold: false }, { text: contentHash, bold: true }], { size: 8, lead: 12, color: MUTED });
  } else if (status === 'enviada' && publicUrl) {
    draw('Para aceitar ou recusar, use o link:', M, y, 9.5, F.r, MUTED);
    y -= 14;
    paragraph([{ text: publicUrl, bold: false }], { size: 8.5, lead: 12, color: BRAND });
  } else if (status !== 'enviada') {
    draw(`Situação: ${status}`, M, y, 9.5, F.b, MUTED);
  }

  pages.forEach((p, i) => {
    const s = `${doc.company.name}${footer ? ` · ${footer}` : ''}`;
    p.drawText(clean(s).slice(0, 110), { x: M, y: 28, size: 7.5, font: F.r, color: MUTED });
    const n = `página ${i + 1} de ${pages.length}`;
    p.drawText(n, { x: A4[0] - M - width(n, 7.5, F.r), y: 28, size: 7.5, font: F.r, color: MUTED });
  });
  return Buffer.from(await pdf.save());
}
