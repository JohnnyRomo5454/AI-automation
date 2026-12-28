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
    rows = parse(buffer, { bom: true, trim: true, skip_empty_lines: true, max_record_size: 10000 });
  } else throw new Error();
  const header = rows.shift()?.map((v) => (typeof v === "string" ? v.trim().toLowerCase() : "")) ?? [];
  if (!header.some((v) => ["nombre", "name"].includes(v)) || !rows.length || rows.length > 1000) throw new Error();
  return rows.map((row) => {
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
    const firstName = z.string().min(1).max(120).parse(get("nombre", "name"));
    const raw = get("email", "correo"),
      number = get("phone", "telefono", "teléfono");
    const email = normalizeEmail(raw),
      phone = normalizePhone(number);
    if ((raw && !email) || (number && !phone) || (!email && !phone)) throw new Error();
    return { firstName, email, phone, company: get("company", "empresa") || undefined };
  });
}
export async function importContacts(crm: CrmAdapter, file: File, ownerId: string) {
  const rows = await contactsFile(file);
  const contacts = await crm.listContacts();
  const emails = new Set(contacts.map((c) => c.email)),
    phones = new Set(contacts.map((c) => c.phone));
  let added = 0;
  for (const r of rows) {
    if ((r.email && emails.has(r.email)) || (r.phone && phones.has(r.phone))) continue;
    await crm.createContact({ ...r, ownerId });
    emails.add(r.email);
    phones.add(r.phone);
    added++;
  }
  return { added, skipped: rows.length - added };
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
