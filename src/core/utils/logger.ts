export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  /** Logger with the same output and a nested scope: "leads" -> "leads.dedupe". */
  child(scope: string): Logger;
}

export interface LoggerOptions {
  scope?: string;
  level?: LogLevel;
  now?: () => Date;
  write?: (line: string) => void;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const HIDDEN = "[REDACTED]";

const SECRET_KEY = /(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|credential|private[_-]?key)$/i;
const SECRET_VALUES: readonly [RegExp, string][] = [
  [/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`],
  [/\b(?:sk|pk|pat|xox[abp]|ghp|key)[-_][\w-]{12,}/g, HIDDEN],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, HIDDEN],
  [/([?&](?:api_?key|(?:access_)?token|secret)=)[^&\s"]+/gi, `$1${HIDDEN}`],
];

/** Deep copy that is safe to log: secrets hidden, errors readable, cycles cut. */
export function redact(value: unknown, ancestors: readonly object[] = []): unknown {
  if (typeof value === "string") {
    return SECRET_VALUES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
  if (ancestors.includes(value)) return "[Circular]";

  const path = [...ancestors, value];
  if (Array.isArray(value)) return value.map((item) => redact(item, path));
  const source: Record<string, unknown> =
    value instanceof Error
      ? {
          ...value,
          name: value.name,
          message: value.message,
          stack: value.stack,
          ...(value.cause === undefined ? {} : { cause: value.cause }),
        }
      : (value as Record<string, unknown>);
  return Object.fromEntries(
    Object.entries(source).map(([key, item]) => [
      key,
      SECRET_KEY.test(key) && item !== undefined && item !== null && item !== "" ? HIDDEN : redact(item, path),
    ]),
  );
}

/** One JSON object per line, ready for any log service. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const { scope, level = "info", now = () => new Date(), write = (line) => process.stdout.write(`${line}\n`) } = options;

  const log = (lineLevel: LogLevel) => (message: string, fields?: LogFields) => {
    if (ORDER[lineLevel] < ORDER[level]) return;
    const safe = redact(fields ?? {}) as LogFields;
    write(JSON.stringify({ ...safe, time: now().toISOString(), level: lineLevel, scope, message: redact(message) }));
  };

  return {
    debug: log("debug"),
    info: log("info"),
    warn: log("warn"),
    error: log("error"),
    child: (name) => createLogger({ ...options, scope: scope ? `${scope}.${name}` : name }),
  };
}

const ignore = (): void => undefined;
export const silentLogger: Logger = {
  debug: ignore, info: ignore, warn: ignore, error: ignore, child: () => silentLogger,
};
