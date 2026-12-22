/** A call transcript or an email thread as a list of turns with a speaker. */
import { fold, newText } from "../../../src/core/index.ts";

export interface Turn {
  /** Missing when the text does not say who spoke. */
  speaker?: string;
  text: string;
}

export interface Conversation {
  /** Id of the call or thread in your phone or mail system. The same one twice is saved once. */
  id: string;
  type: "call" | "email";
  /** Where the note and tasks go. */
  target: { type: "lead" | "contact" | "deal"; id: string };
  /** A transcript with lines like "Laura: ...". */
  text?: string;
  /** Or the messages of a thread, oldest first. */
  messages?: readonly { from: string; text: string }[];
  /** ISO date. "Friday" counts from here. */
  occurredAt?: string;
}

const LINE = /^\s*(?:\[[\d:.]+\]\s*)?(\p{Lu}[\p{L} .'-]{0,30}?)\s*:\s+(.*)$/u;

export function turnsOf({ text, messages }: Conversation): Turn[] {
  // Replies quote the whole thread: each message keeps only what is new in it.
  if (messages) return messages.map(({ from, text: body }) => ({ speaker: from, text: newText(body).replace(/\n+/g, " ") })).filter((turn) => turn.text !== "");
  const turns: Turn[] = [];
  for (const line of (text ?? "").split("\n")) {
    const match = LINE.exec(line);
    if (match) turns.push({ speaker: match[1]!, text: match[2]! });
    else if (line.trim() === "") continue;
    else {
      const last = turns.at(-1);
      if (last) last.text = `${last.text} ${line.trim()}`;
      else turns.push({ text: line.trim() });
    }
  }
  return turns;
}

export const asText = (turns: readonly Turn[]): string => turns.map(({ speaker, text }) => (speaker === undefined ? text : `${speaker}: ${text}`)).join("\n");

/**
 * What the customer said. Speakers of the team are told apart by name; when nobody is named,
 * everything counts, so an upset customer is never missed.
 */
export function customerTurns(turns: readonly Turn[], team: readonly string[]): Turn[] {
  const names = new Set(team.map(fold));
  return turns.filter(({ speaker }) => speaker === undefined || !(names.has(fold(speaker)) || names.has(fold(speaker.split(/[\s@<]/)[0] ?? ""))));
}
