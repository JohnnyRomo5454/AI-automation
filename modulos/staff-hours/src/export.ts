/** CSV for payroll or a spreadsheet, and a PDF summary to sign or file. */
import PDFDocument from "pdfkit";
import { formatMoney, toCsv } from "../../../src/core/index.ts";
import type { TimeEntry } from "./log.ts";
import type { PayrollSummary } from "./pay.ts";

export function summaryCsv(summary: PayrollSummary): string {
  const { from, to } = summary.period;
  return toCsv([
    ["employee_id", "name", "from", "to", "regular_hours", "overtime_hours", "rate", "pay", "currency", "unconfirmed_hours"],
    ...summary.employees.map((row) => [row.employeeId, row.name, from, to, row.regular, row.overtime, row.rate, row.pay, summary.currency, row.pending]),
    ...summary.unlisted.map((row) => [row.employeeId, "NOT IN THE CONFIG: NO RATE", from, to, row.hours, null, null, null, summary.currency, null]),
  ]);
}

export function entriesCsv(entries: readonly TimeEntry[], names: ReadonlyMap<string, string>): string {
  return toCsv([
    ["date", "employee_id", "name", "project", "hours", "status", "source"],
    ...entries.map((entry) => [entry.date, entry.employeeId, names.get(entry.employeeId) ?? "", entry.project, entry.hours, entry.status, entry.source]),
  ]);
}

export function summaryPdf(summary: PayrollSummary, company: string, createdAt: Date): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 56, info: { Title: `Hours ${summary.period.from}`, Author: company, CreationDate: createdAt } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const left = 56;
  const width = doc.page.width - left * 2;
  const columns = [0, 200, 265, 330, 395].map((x) => left + x);
  const money = (value: number) => formatMoney(value, summary.currency);

  doc.font("Helvetica-Bold").fontSize(16).fillColor("#191919").text(company, left, 56);
  doc.font("Helvetica").fontSize(11).fillColor("#666666").text(`Hours and pay · ${summary.period.from} to ${summary.period.to}`);
  doc.moveDown(1.5);

  const row = (values: string[], bold = false) => {
    if (doc.y > doc.page.height - 90) doc.addPage();
    const y = doc.y;
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).fillColor("#191919");
    let bottom = y;
    for (const [index, value] of values.entries()) {
      const x = columns[index]!;
      const next = columns[index + 1] ?? left + width;
      doc.text(value, x, y, { width: next - x - 6, ...(index > 0 && { align: "right" }) });
      bottom = Math.max(bottom, doc.y);
    }
    doc.x = left;
    doc.y = bottom + 3;
  };
  const rule = () => {
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor("#d9d9d6").stroke();
    doc.y += 6;
  };

  row(["Employee", "Regular", "Overtime", "Rate", "Pay"], true);
  rule();
  for (const employee of summary.employees) {
    row([employee.name, `${employee.regular} h`, `${employee.overtime} h`, money(employee.rate), money(employee.pay)]);
    const detail = [
      ...employee.projects.map((item) => `${item.project}: ${item.hours} h`),
      ...(employee.pending > 0 ? [`Not confirmed, not paid: ${employee.pending} h`] : []),
    ].join(" · ");
    doc.font("Helvetica").fontSize(8).fillColor("#666666").text(detail, left, doc.y, { width });
    doc.y += 6;
  }
  rule();
  row(["Total", `${summary.totals.regular} h`, `${summary.totals.overtime} h`, "", money(summary.totals.pay)], true);
  for (const { employeeId, hours } of summary.unlisted) {
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#b42318").text(`Not in the total: ${hours} h of "${employeeId}", who has no rate in the config.`, left, doc.y + 4, { width });
  }
  doc.y += 24;
  doc.font("Helvetica").fontSize(8).fillColor("#666666").text("Gross pay before taxes and deductions.", left, doc.y, { width });
  doc.end();
  return done;
}
