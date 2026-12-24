/**
 * The report as an email (inline styles and tables, which every mail client understands) and as a short
 * text for WhatsApp or Slack. Everything that comes from the CRM is escaped.
 */
import type { Language } from "../../../src/core/index.ts";
import { change, duration, money, periodLabel } from "./format.ts";
import { STEP_NAMES } from "./insights.ts";
import type { Metrics } from "./metrics.ts";

export interface ReportContent {
  company: string;
  language: Language;
  timezone: string;
  metrics: Metrics;
  summary: readonly string[];
  recommendations: readonly string[];
  aiWritten: boolean;
}

const LABELS = {
  en: {
    title: "Weekly sales report",
    newLeads: "New leads",
    firstAnswer: "First answer",
    won: "Won",
    forgotten: "Forgotten leads",
    median: "median",
    waiting: "waiting for a reply",
    deals: "deals",
    dealsHead: "Deals",
    previous: "week before",
    summary: "Summary",
    todo: "3 things to do this week",
    sources: "New leads by source",
    funnel: "Conversion by stage",
    funnelNote: (days: number) => `Leads of the last ${days} days and how far they got.`,
    ofPrevious: "of previous step",
    closed: "Closed this week",
    lost: "Lost",
    pipeline: "Open pipeline",
    stage: "Stage",
    amount: "Amount",
    team: "Salespeople",
    person: "Salesperson",
    leads: "Leads",
    open: "Open",
    quiet: "Quiet",
    answers: "Answers in",
    lead: "Lead",
    days: "Days quiet",
    status: "Status",
    waitingFlag: "Waiting for your reply",
    idleFlag: "No activity",
    unassigned: "Unassigned",
    none: "Nothing this week.",
    more: (count: number) => `and ${count} more in the CRM`,
    footer: "Numbers are counted from your CRM.",
    aiFooter: "Summary and recommendations worded by AI; figures checked line by line.",
    doThis: "Do this week",
    fullReport: "Full report in your email.",
  },
  es: {
    title: "Reporte de ventas de la semana",
    newLeads: "Clientes nuevos",
    firstAnswer: "Primera respuesta",
    won: "Ventas",
    forgotten: "Clientes sin atender",
    median: "lo normal",
    waiting: "por responder",
    deals: "ventas",
    dealsHead: "Ventas",
    previous: "semana anterior",
    summary: "Resumen",
    todo: "3 cosas para esta semana",
    sources: "De dónde llegaron",
    funnel: "Cuántos avanzan en cada etapa",
    funnelNote: (days: number) => `Clientes de los últimos ${days} días y hasta dónde llegaron.`,
    ofPrevious: "del paso anterior",
    closed: "Cerradas esta semana",
    lost: "Perdidas",
    pipeline: "Ventas abiertas",
    stage: "Etapa",
    amount: "Monto",
    team: "Vendedores",
    person: "Vendedor",
    leads: "Clientes",
    open: "Abiertas",
    quiet: "Sin atender",
    answers: "Responde en",
    lead: "Cliente",
    days: "Días sin atender",
    status: "Estado",
    waitingFlag: "Espera tu respuesta",
    idleFlag: "Sin actividad",
    unassigned: "Sin asignar",
    none: "Nada esta semana.",
    more: (count: number) => `y ${count} más en el CRM`,
    footer: "Los números salen de tu CRM.",
    aiFooter: "Resumen y recomendaciones redactados por IA; cifras verificadas línea por línea.",
    doThis: "Para esta semana",
    fullReport: "El reporte completo está en tu correo.",
  },
} as const;

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);

const INK = "#191919";
const MUTED = "#666666";
const LINE = "#e6e6e3";
const BAR = "#257de0";
const GOOD = "#006d12";
const BAD = "#b3261e";

/** Arrow and number, so the direction is not told by color alone. */
function delta(current: number, previous: number, language: Language): string {
  const percent = change(current, previous);
  const label = LABELS[language].previous;
  if (percent === undefined) return `<span style="color:${MUTED}">${previous} ${label}</span>`;
  const color = percent > 0 ? GOOD : percent < 0 ? BAD : MUTED;
  const arrow = percent > 0 ? "▲" : percent < 0 ? "▼" : "■";
  return `<span style="color:${color}">${arrow} ${Math.abs(percent)}%</span> <span style="color:${MUTED}">vs ${previous}</span>`;
}

const tile = (label: string, value: string, note: string): string =>
  `<td class="tile" width="25%" valign="top" style="padding:6px">
<div style="border:1px solid ${LINE};border-radius:8px;padding:12px">
<div style="font-size:12px;color:${MUTED}">${label}</div>
<div style="font-size:24px;line-height:32px;font-weight:600;color:${INK};white-space:nowrap">${value}</div>
<div style="font-size:12px;color:${MUTED}">${note}</div>
</div></td>`;

const heading = (text: string, note = ""): string =>
  `<h2 style="margin:28px 0 8px;font-size:16px;color:${INK}">${text}</h2>${note ? `<p style="margin:0 0 8px;font-size:12px;color:${MUTED}">${note}</p>` : ""}`;

function table(head: readonly string[], rows: readonly string[][], align: readonly ("left" | "right")[]): string {
  const cell = (tag: "th" | "td", value: string, index: number, style: string) =>
    `<${tag} align="${align[index] ?? "left"}" style="padding:6px 4px;border-bottom:1px solid ${LINE};${style}">${value}</${tag}>`;
  return `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;color:${INK}">
<tr>${head.map((value, index) => cell("th", value, index, `font-weight:600;font-size:12px;color:${MUTED}`)).join("")}</tr>
${rows.map((row) => `<tr>${row.map((value, index) => cell("td", value, index, "")).join("")}</tr>`).join("\n")}
</table>`;
}

/** One-color horizontal bars, each with its number written next to it. */
function bars(rows: readonly { label: string; value: number; note: string }[]): string {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return `<table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;color:${INK}">
${rows
  .map(({ label, value, note }) => {
    const width = value === 0 ? 0 : Math.max(2, Math.round((value / max) * 100));
    return `<tr>
<td width="30%" style="padding:4px 8px 4px 0">${label}</td>
<td width="42%" style="padding:4px 0"><div style="width:${width}%;height:10px;background:${BAR};border-radius:0 4px 4px 0"></div></td>
<td width="28%" align="right" style="padding:4px 0;white-space:nowrap">${note}</td>
</tr>`;
  })
  .join("\n")}
</table>`;
}

export function renderHtml(content: ReportContent): string {
  const { metrics, language, timezone } = content;
  const L = LABELS[language];
  const { leads, response, won, lost, funnel, pipeline, team, forgotten } = metrics;
  const period = periodLabel(metrics.period.from, metrics.period.to, timezone, language);
  const muted = (text: string) => `<span style="color:${MUTED}">${text}</span>`;
  const empty = `<p style="font-size:13px;color:${MUTED}">${L.none}</p>`;
  const name = (value: string) => (value === "Unassigned" ? L.unassigned : escapeHtml(value));

  const tiles = [
    tile(L.newLeads, String(leads.total), delta(leads.total, leads.previous, language)),
    tile(L.firstAnswer, duration(response.medianMinutes, language), L.median),
    tile(L.won, money(won.amounts, language), `${won.count} ${L.deals}`),
    tile(L.forgotten, String(forgotten.total), `${forgotten.waiting} ${L.waiting}`),
  ];

  const sources = leads.bySource.length
    ? bars(
        leads.bySource.map((row) => ({
          label: escapeHtml(row.source),
          value: row.count,
          note: `${row.count} ${muted(`(${row.previous})`)}`,
        })),
      ) + `<p style="margin:4px 0 0;font-size:12px;color:${MUTED}">( ) ${L.previous}</p>`
    : empty;

  const steps = bars(
    funnel.steps.map((step) => ({
      label: STEP_NAMES[language][step.step],
      value: step.count,
      note: step.fromPrevious === null ? String(step.count) : `${step.count} ${muted(`· ${step.fromPrevious}%`)}`,
    })),
  );

  const closed = table(
    ["", L.dealsHead, L.amount, L.previous],
    [
      [L.won, String(won.count), money(won.amounts, language), `${won.previous} · ${money(won.previousAmounts, language)}`],
      [L.lost, String(lost.count), money(lost.amounts, language), String(lost.previous)],
    ],
    ["left", "right", "right", "right"],
  );

  const open = table(
    [L.stage, L.dealsHead, L.amount],
    pipeline.map((stage) => [escapeHtml(stage.stage), String(stage.count), money(stage.amounts, language)]),
    ["left", "right", "right"],
  );

  const people = table(
    [L.person, L.leads, L.won, L.amount, L.lost, L.open, L.quiet, L.answers],
    team.map((row) => [
      name(row.name),
      String(row.newLeads),
      String(row.won),
      money(row.wonAmounts, language),
      String(row.lost),
      String(row.openDeals),
      String(row.forgotten),
      duration(row.responseMinutes, language),
    ]),
    ["left", "right", "right", "right", "right", "right", "right", "right"],
  );

  const hidden = forgotten.total - forgotten.leads.length;
  const quiet = forgotten.leads.length
    ? table(
        [L.lead, L.person, L.days, L.status],
        forgotten.leads.map((lead) => [
          escapeHtml(lead.name),
          lead.owner === null ? L.unassigned : escapeHtml(lead.owner),
          String(lead.idleDays),
          lead.waiting ? `<strong style="color:${BAD}">● ${L.waitingFlag}</strong>` : muted(`○ ${L.idleFlag}`),
        ]),
        ["left", "left", "right", "left"],
      ) + (hidden > 0 ? `<p style="margin:6px 0 0;font-size:12px;color:${MUTED}">${L.more(hidden)}</p>` : "")
    : empty;

  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(content.company)} · ${L.title} · ${period}</title>
<style>
@media (max-width: 520px) {
  .tile { display: inline-block !important; width: 50% !important; box-sizing: border-box; }
  .page { padding: 16px !important; }
  .wide th, .wide td { padding: 6px 2px !important; font-size: 11px !important; }
}
</style>
</head>
<body style="margin:0;padding:16px 8px;background:#f4f4f2;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;background:#ffffff;border-radius:12px;text-align:left">
<tr><td class="page" style="padding:28px">
<div style="font-size:13px;color:${MUTED}">${escapeHtml(content.company)} · ${period}</div>
<h1 style="margin:4px 0 16px;font-size:24px;color:${INK}">${L.title}</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px;width:calc(100% + 12px)"><tr>
${tiles.join("\n")}
</tr></table>
${heading(L.summary)}
<div style="font-size:14px;line-height:22px;color:${INK}">${content.summary.map((line) => `<div style="margin-bottom:4px">${escapeHtml(line)}</div>`).join("")}</div>
${heading(L.todo)}
<ol style="margin:0;padding:12px 16px 12px 36px;background:#eef5fd;border-radius:8px;font-size:14px;line-height:22px;color:${INK}">
${content.recommendations.map((line) => `<li style="margin-bottom:4px">${escapeHtml(line)}</li>`).join("\n")}
</ol>
${heading(L.sources)}
${sources}
${heading(L.funnel, L.funnelNote(funnel.days))}
${steps}
${heading(L.closed)}
${closed}
${heading(L.pipeline)}
${open}
${heading(L.team)}
<div class="wide" style="overflow-x:auto">${people}</div>
${heading(L.forgotten)}
${quiet}
<p style="margin:28px 0 0;font-size:12px;color:${MUTED}">${L.footer}${content.aiWritten ? ` ${L.aiFooter}` : ""}</p>
</td></tr></table>
</td></tr></table>
</body>
</html>
`;
}

/** Both WhatsApp and Slack read `*bold*`. */
export function renderText(content: ReportContent): string {
  const { metrics, language, timezone } = content;
  const L = LABELS[language];
  const { leads, response, won, lost, forgotten } = metrics;
  const sources = leads.bySource.map((row) => `${row.source} ${row.count}`).join(", ");
  return [
    `*${content.company} · ${L.title}*`,
    periodLabel(metrics.period.from, metrics.period.to, timezone, language),
    "",
    ...content.summary,
    "",
    `• ${L.newLeads}: ${leads.total}${sources ? ` (${sources})` : ""}`,
    `• ${L.firstAnswer}: ${duration(response.medianMinutes, language)}`,
    `• ${L.won}: ${won.count} · ${money(won.amounts, language)} | ${L.lost}: ${lost.count} · ${money(lost.amounts, language)}`,
    `• ${L.forgotten}: ${forgotten.total} (${forgotten.waiting} ${L.waiting})`,
    "",
    `*${L.doThis}*`,
    ...content.recommendations.map((line, index) => `${index + 1}. ${line}`),
  ].join("\n");
}

export const subjectFor = (content: ReportContent): string =>
  `${content.company} · ${LABELS[content.language].title} · ${periodLabel(content.metrics.period.from, content.metrics.period.to, content.timezone, content.language)}`;
