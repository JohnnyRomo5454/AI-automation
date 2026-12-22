/** Small helpers so every demo looks the same. Colors turn off with NO_COLOR or when output is not a terminal. */

function colorsEnabled(): boolean {
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR) return process.env.FORCE_COLOR !== "0";
  return process.stdout.isTTY;
}

const enabled = colorsEnabled();
const style =
  (open: number, close: number) =>
  (text: string): string =>
    enabled ? `\u001b[${open}m${text}\u001b[${close}m` : text;

export const color = {
  bold: style(1, 22),
  dim: style(2, 22),
  red: style(31, 39),
  green: style(32, 39),
  yellow: style(33, 39),
  blue: style(34, 39),
  magenta: style(35, 39),
  cyan: style(36, 39),
};

export const print = (line = ""): void => console.log(line);

export function title(text: string, subtitle?: string): void {
  const width = Math.max(text.length, subtitle?.length ?? 0) + 2;
  print();
  print(color.cyan(`╭${"─".repeat(width)}╮`));
  print(`${color.cyan("│")} ${color.bold(text.padEnd(width - 1))}${color.cyan("│")}`);
  if (subtitle) print(`${color.cyan("│")} ${color.dim(subtitle.padEnd(width - 1))}${color.cyan("│")}`);
  print(color.cyan(`╰${"─".repeat(width)}╯`));
}

export function section(text: string): void {
  print();
  print(color.bold(color.blue(`▸ ${text}`)));
}

/** Aligned "label  value" line. */
export function row(label: string, value: string): void {
  print(`  ${color.dim(label.padEnd(10))} ${value}`);
}

/** Breaks a line at spaces so it fits in `width` columns. */
function wrap(line: string, width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of line.split(" ")) {
    if (current && current.length + word.length + 1 > width) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  return [...lines, current];
}

/** Multi-line text with a bar on the left. */
export function quote(text: string): void {
  for (const line of text.split("\n").flatMap((item) => wrap(item, 76))) {
    print(`  ${color.dim("┃")} ${line}`.trimEnd());
  }
}
