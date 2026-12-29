import { Temporal } from "@js-temporal/polyfill";
import type { Transaction } from "@electric-sql/pglite";

import { businessHoursSchema } from "../core/index.ts";
// Require an explicit named zone. A numeric offset cannot follow DST.
export const zoneSchema = businessHoursSchema.shape.timezone
  .unwrap()
  .trim()
  .regex(/^[A-Za-z]/);

export class FieldError extends Error {
  constructor(
    readonly es: string,
    readonly en: string,
  ) {
    super(es);
  }
}
export async function businessZone(tx: Transaction) {
  return (await tx.query<{ zone: string }>("select zone from panel_zone")).rows[0]!.zone;
}
export function localTime(iso: string, zone: string) {
  return Temporal.Instant.from(iso).toZonedDateTimeISO(zone).toPlainDateTime().toString({ smallestUnit: "minute" });
}
export function instant(date: string, zone: string) {
  try {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(date)) throw new Error();
    return Temporal.PlainDateTime.from(date)
      .toZonedDateTime(zone, { disambiguation: "reject" })
      .toInstant()
      .toString({ smallestUnit: "millisecond" });
  } catch {
    throw new FieldError(
      "Fecha y hora · elige una hora válida que no se repita en " + zone,
      "Date and time · choose a valid, unambiguous time in " + zone,
    );
  }
}
export function dollars(raw: string) {
  const value = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(raw) ? raw.replaceAll(",", "") : raw.replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value))
    throw new FieldError("Revisa el importe en USD. Ejemplo 1,500.25", "Check the USD amount. Example 1,500.25");
  const [whole, fraction = ""] = value.split(".");
  return (Number(whole) * 100 + Number(fraction.padEnd(2, "0"))) / 100;
}
