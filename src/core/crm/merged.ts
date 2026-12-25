import type { Contact } from "./types.ts";

/** Custom field of a contact that was merged into another one, with the id of the one that was kept. */
export const MERGED_INTO_FIELD = "merged_into";

/** Undefined for a contact that is nobody's duplicate. */
export function mergedInto(contact: Contact): string | undefined {
  const id = contact.customFields[MERGED_INTO_FIELD];
  return typeof id === "string" && id !== "" ? id : undefined;
}
