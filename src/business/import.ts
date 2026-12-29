import { FieldError } from "./fields.ts";
import { parse } from "csv-parse/sync";
import { unzipSync } from "fflate";
import { readSheet } from "read-excel-file/node";
import { z } from "zod";
import { normalizeEmail, normalizePhone, toCsv, type CrmAdapter } from "../core/index.ts";

export async function contactsFile(file: File) {
  if (!file.size || file.size > 2_000_000) throw new Error();
  const buffer = Buffer.from(await file.arrayBuffer());
  let rows: unknown[][];
  if (/\.xlsx$/i.test(file.name)) {
    let bytes = 0;
    unzipSync(buffer, {
      filter: (item) => {
        bytes += item.originalSize;
        if (bytes > 12_000_000 || item.name.includes("..")) throw new Error();
        return false;
      },
    });
    rows = await readSheet(buffer);
  } else if (/\.csv$/i.test(file.name)) {
    rows = parse(buffer, { bom: true, trim: true, skip_empty_lines: false, relax_column_count: true, max_record_size: 10000 });
  } else throw new Error();
  const header = rows.shift()?.map((v) => (typeof v === "string" ? v.trim().toLowerCase() : "")) ?? [];
  if (!header.some((v) => ["nombre", "name"].includes(v)) || !rows.length || rows.length > 1000) throw new Error();
  return rows.map((row, index) => {
    const line = index + 2;
    try {
      function get(...keys: string[]) {
        const v = row[header.findIndex((h) => keys.includes(h))];
        return v == null
          ? ""
          : z
              .union([z.string(), z.number()])
              .parse(v)
              .toString()
              .trim()
              .replace(/^'(?=[+@=-])/, "");
      }
      const firstName = get("nombre", "name");
      if (!firstName || firstName.length > 120) throw new Error("Nombre / Name");
      const raw = get("email", "correo"),
        number = get("phone", "telefono", "teléfono");
      const email = normalizeEmail(raw),
        phone = normalizePhone(number);
      if (raw && !email) throw new Error("Correo / Email");
      if (number && !phone) throw new Error("Teléfono / Phone");
      if (!email && !phone) throw new Error("Falta correo o teléfono / Email or phone required");
      return { line, data: { firstName, email, phone, company: get("company", "empresa") || undefined } };
    } catch (e) {
      return { line, issue: e instanceof Error && !(e instanceof z.ZodError) ? e.message : "Formato / Format" };
    }
  });
}
export async function importContacts(
  crm: CrmAdapter,
  file: File,
  ownerId: string,
  contacts: { email: string | null; phone: string | null }[],
  preview = false,
  en = false,
) {
  const rows = await contactsFile(file);

  const emails = new Set(contacts.map((c) => c.email)),
    phones = new Set(contacts.map((c) => c.phone));
  let added = 0;
  const report: string[] = [];
  let invalid = 0;
  for (const row of rows) {
    const r = row.data;
    if (!r) {
      report.push(row.line + " · " + row.issue);
      invalid++;
      continue;
    }
    const label = row.line + " · " + r.firstName + " · " + (r.email ?? r.phone);
    if ((r.email && emails.has(r.email)) || (r.phone && phones.has(r.phone))) {
      report.push(label + (en ? " · Duplicate" : " · Duplicado"));
      continue;
    }
    report.push(label + " ✓");
    if (!preview) await crm.createContact({ ...r, ownerId });
    if (r.email) emails.add(r.email);
    if (r.phone) phones.add(r.phone);
    added++;
  }
  if (!preview && invalid === rows.length) throw new FieldError("No hay filas válidas", "No valid rows");
  return { added, skipped: rows.length - added, report: report.join("\n") };
}
export async function exportContacts(crm: CrmAdapter) {
  return (
    "\uFEFF" +
    toCsv([
      ["Name", "Email", "Phone", "Company"],
      ...(await crm.listContacts()).map((c) => [
        [c.firstName, c.lastName].filter(Boolean).join(" "),
        c.email,
        c.phone,
        c.company,
      ]),
    ])
  );
}
