/** Draws the document with PDFKit (MIT). Its built-in fonts cover English and Spanish. */
import PDFDocument from "pdfkit";
import type { DocumentModel } from "./document.ts";

const INK = "#191919";
const MUTED = "#666666";
const LINE = "#d9d9d6";
const ACCENT = "#1d4f91";
const MARGIN = 56;

export function renderPdf(model: DocumentModel, createdAt: Date): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "LETTER",
    margin: MARGIN,
    info: { Title: `${model.title} ${model.number}`, Author: model.company[0] ?? "", CreationDate: createdAt },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const width = doc.page.width - MARGIN * 2;
  const right = MARGIN + width;
  const half = width / 2 - 8;
  const rule = (color = LINE) => {
    doc.moveTo(MARGIN, doc.y).lineTo(right, doc.y).strokeColor(color).lineWidth(1).stroke();
    doc.y += 10;
  };
  const text = (value: string, options: PDFKit.Mixins.TextOptions = {}) => {
    doc.text(value, MARGIN, doc.y, { width, ...options });
  };
  const label = (value: string) => {
    doc.font("Helvetica-Bold").fontSize(10).fillColor(ACCENT);
    text(value.toUpperCase(), { characterSpacing: 0.6 });
    doc.y += 4;
    doc.font("Helvetica").fontSize(10).fillColor(INK);
  };
  /** Starts a new page when the next block would be split. */
  const room = (height: number) => {
    if (doc.y + height > doc.page.height - MARGIN) doc.addPage();
  };

  // Header: the company on the left, the document on the right.
  const top = MARGIN;
  const [name = "", ...details] = model.company;
  doc.font("Helvetica-Bold").fontSize(16).fillColor(INK).text(name, MARGIN, top, { width: half });
  doc.font("Helvetica").fontSize(9).fillColor(MUTED);
  for (const line of details) doc.text(line, MARGIN, doc.y, { width: half });
  const left = doc.y;
  doc.font("Helvetica-Bold").fontSize(18).fillColor(ACCENT).text(model.title, right - half, top, { width: half, align: "right" });
  doc.fontSize(9).fillColor(INK);
  for (const [key, value] of model.meta) {
    doc.font("Helvetica").text(`${key}: ${value}`, right - half, doc.y + 2, { width: half, align: "right" });
  }
  doc.y = Math.max(left, doc.y) + 20;
  rule(ACCENT);

  label(model.customerLabel);
  for (const line of model.customer) text(line);
  doc.y += 18;

  const row = (first: string, second: string, bold: boolean) => {
    const y = doc.y;
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").text(first, MARGIN, y, { width: width - 140 });
    const after = doc.y;
    doc.text(second, right - 140, y, { width: 140, align: "right" });
    doc.y = Math.max(after, doc.y) + 4;
  };

  doc.fontSize(9).fillColor(MUTED);
  row(...model.itemHeader, true);
  rule();
  doc.fontSize(11).fillColor(INK);
  row(model.item.title, model.item.amount, false);
  rule();

  doc.fontSize(10);
  for (const [key, value, strong] of model.totals) {
    const y = doc.y;
    doc.font(strong ? "Helvetica-Bold" : "Helvetica").fontSize(strong ? 13 : 10).fillColor(strong ? INK : MUTED);
    doc.text(key, right - 290, y, { width: 140, align: "right" });
    doc.fillColor(INK).text(value, right - 140, y, { width: 140, align: "right" });
    doc.y += strong ? 6 : 3;
  }
  doc.y += 14;

  if (model.scope) {
    room(70);
    label(model.scope.label);
    text(model.scope.text, { lineGap: 2 });
    doc.y += 14;
  }
  if (model.payment) {
    room(70);
    label(model.payment.label);
    text(model.payment.text, { lineGap: 2 });
    doc.y += 14;
  }
  if (model.terms) {
    room(60);
    label(model.terms.label);
    for (const [index, clause] of model.terms.clauses.entries()) {
      text(`${index + 1}. ${clause}`, { lineGap: 2 });
      doc.y += 4;
    }
    doc.y += 10;
  }
  if (model.signatures) {
    room(90);
    doc.y += 44;
    const y = doc.y;
    for (const [index, signer] of model.signatures.entries()) {
      const x = index === 0 ? MARGIN : right - half;
      doc.moveTo(x, y).lineTo(x + half, y).strokeColor(INK).lineWidth(0.7).stroke();
      doc.font("Helvetica").fontSize(9).fillColor(INK).text(signer, x, y + 6, { width: half });
    }
    doc.y = y + 30;
  }

  room(30);
  doc.y += 16;
  doc.font("Helvetica").fontSize(9).fillColor(MUTED);
  text(model.footer, { align: "center" });

  doc.end();
  return done;
}
