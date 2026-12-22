import { stripVTControlCharacters } from "node:util";

/** Small terminal toolkit for the demos. Honors NO_COLOR and FORCE_COLOR. */
const enabled = (): boolean =>
  !process.env.NO_COLOR && (process.stdout.isTTY || Boolean(process.env.FORCE_COLOR) || Boolean(process.env.CI));

const style = (open: number, close: number) => (text: string | number) =>
  enabled() ? `\u001b[${open}m${text}\u001b[${close}m` : String(text);

export const bold = style(1, 22);
export const dim = style(2, 22);
export const red = style(31, 39);
export const green = style(32, 39);
export const yellow = style(33, 39);
export const blue = style(34, 39);
export const magenta = style(35, 39);
export const cyan = style(36, 39);

const width = (text: string): number => [...stripVTControlCharacters(text)].length;
const pad = (text: string, size: number): string => text + " ".repeat(Math.max(0, size - width(text)));

export function wrap(text: string, max: number): string[] {
  return text.split("\n").flatMap((line) => {
    const lines: string[] = [];
    let current = "";
    for (const word of line.split(" ")) {
      if (current && width(current) + 1 + width(word) > max) {
        lines.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    return [...lines, current];
  });
}

export function box(lines: readonly string[], color: (text: string) => string = cyan, max = 76): string {
  const content = lines.flatMap((line) => wrap(line, max));
  const size = Math.max(...content.map(width));
  return [
    color(`╭${"─".repeat(size + 2)}╮`),
    ...content.map((line) => `${color("│")} ${pad(line, size)} ${color("│")}`),
    color(`╰${"─".repeat(size + 2)}╯`),
  ].join("\n");
}

export function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const sizes = header.map((title, i) => Math.max(width(title), ...rows.map((row) => width(row[i] ?? ""))));
  const line = (cells: readonly string[]) => `  ${sizes.map((size, i) => pad(cells[i] ?? "", size)).join("  ")}`.trimEnd();
  return [line(header.map(bold)), dim(`  ${sizes.map((size) => "─".repeat(size)).join("  ")}`), ...rows.map(line)].join("\n");
}

export const heading = (text: string): string => `\n${bold(cyan(`▸ ${text}`))}`;
export const step = (label: string, detail: string): string => `  ${green("✔")} ${pad(label, 12)} ${detail}`;
