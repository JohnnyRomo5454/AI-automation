/** Regular and overtime hours, and what they are worth. Plain arithmetic: no AI here. */
import { daysBetween, roundMoney } from "../../../src/core/index.ts";
import type { Employee, StaffHoursConfig } from "./config.ts";
import type { TimeEntry } from "./log.ts";

export type PeriodKind = "weekly" | "biweekly" | "semimonthly";

export interface Period {
  kind: PeriodKind;
  /** Both inclusive, YYYY-MM-DD. */
  from: string;
  to: string;
}

export const addDays = (date: string, days: number): string => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

export const weekday = (date: string): number => new Date(date).getUTCDay();

export const weekStart = (date: string, startsOn: number): string => addDays(date, -((weekday(date) - startsOn + 7) % 7));

/** The pay period that contains a day. */
export function periodOf(kind: PeriodKind, date: string, config: Pick<StaffHoursConfig, "weekStartsOn" | "biweeklyAnchor">): Period {
  if (kind === "weekly") {
    const from = weekStart(date, config.weekStartsOn);
    return { kind, from, to: addDays(from, 6) };
  }
  if (kind === "biweekly") {
    const offset = ((daysBetween(config.biweeklyAnchor, date) % 14) + 14) % 14;
    const from = addDays(date, -offset);
    return { kind, from, to: addDays(from, 13) };
  }
  const month = date.slice(0, 7);
  if (Number(date.slice(8)) <= 15) return { kind, from: `${month}-01`, to: `${month}-15` };
  const [year, number] = month.split("-").map(Number) as [number, number];
  return { kind, from: `${month}-16`, to: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10) };
}

export interface DayHours {
  date: string;
  regular: number;
  overtime: number;
}

const round = (hours: number): number => Math.round(hours * 100) / 100;

/**
 * Splits each day into regular and overtime hours. Daily overtime comes first; hours already counted
 * as daily overtime do not count again towards the week.
 */
export function splitOvertime(entries: readonly TimeEntry[], config: Pick<StaffHoursConfig, "overtime" | "weekStartsOn">): DayHours[] {
  const totals = new Map<string, number>();
  for (const entry of entries) totals.set(entry.date, round((totals.get(entry.date) ?? 0) + entry.hours));
  const { daily, weekly } = config.overtime;
  let week = "";
  let counted = 0;
  return [...totals.keys()].sort().map((date) => {
    const start = weekStart(date, config.weekStartsOn);
    if (start !== week) {
      week = start;
      counted = 0;
    }
    const hours = totals.get(date) ?? 0;
    const overDay = daily === null ? 0 : Math.max(0, hours - daily);
    const rest = hours - overDay;
    const overWeek = weekly === null ? 0 : Math.min(rest, Math.max(0, counted + rest - weekly));
    counted += rest - overWeek;
    return { date, regular: round(rest - overWeek), overtime: round(overDay + overWeek) };
  });
}

export interface EmployeePay {
  employeeId: string;
  name: string;
  regular: number;
  overtime: number;
  rate: number;
  pay: number;
  /** Hours waiting to be confirmed: not paid yet. */
  pending: number;
  projects: { project: string; hours: number }[];
}

export interface PayrollSummary {
  period: Period;
  currency: string;
  employees: EmployeePay[];
  /** Confirmed hours of people who are no longer in the config: without a rate, they are not in the totals. */
  unlisted: { employeeId: string; hours: number }[];
  totals: { regular: number; overtime: number; pay: number; pending: number };
}

export function summarize(entries: readonly TimeEntry[], employees: readonly Employee[], period: Period, config: StaffHoursConfig): PayrollSummary {
  const inside = (date: string) => date >= period.from && date <= period.to;
  const rows = employees.flatMap((employee): EmployeePay[] => {
    const own = entries.filter((entry) => entry.employeeId === employee.id);
    const confirmed = own.filter((entry) => entry.status === "confirmed");
    // All of them go in: a week that starts before the period still counts towards its overtime.
    const days = splitOvertime(confirmed, config).filter((day) => inside(day.date));
    const pending = round(own.filter((entry) => entry.status === "pending" && inside(entry.date)).reduce((sum, entry) => sum + entry.hours, 0));
    if (days.length === 0 && pending === 0) return [];
    const regular = round(days.reduce((sum, day) => sum + day.regular, 0));
    const overtime = round(days.reduce((sum, day) => sum + day.overtime, 0));
    const projects = new Map<string, number>();
    for (const entry of confirmed.filter((item) => inside(item.date))) {
      projects.set(entry.project, round((projects.get(entry.project) ?? 0) + entry.hours));
    }
    return [
      {
        employeeId: employee.id,
        name: employee.name,
        regular,
        overtime,
        rate: employee.rate,
        pay: roundMoney((regular + overtime * config.overtime.multiplier) * employee.rate, config.currency),
        pending,
        projects: [...projects].map(([project, hours]) => ({ project, hours })),
      },
    ];
  });
  const listed = new Set(employees.map((employee) => employee.id));
  const unlisted = new Map<string, number>();
  for (const { employeeId, date, hours, status } of entries) {
    if (status === "confirmed" && inside(date) && !listed.has(employeeId)) unlisted.set(employeeId, round((unlisted.get(employeeId) ?? 0) + hours));
  }
  const sum = (key: "regular" | "overtime" | "pending" | "pay") => round(rows.reduce((total, row) => total + row[key], 0));
  return {
    period,
    currency: config.currency,
    employees: rows,
    unlisted: [...unlisted].map(([employeeId, hours]) => ({ employeeId, hours })),
    totals: { regular: sum("regular"), overtime: sum("overtime"), pending: sum("pending"), pay: roundMoney(sum("pay"), config.currency) },
  };
}
