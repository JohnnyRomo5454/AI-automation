/** The summary and the recommendations as fixed rules write them. The AI only rewords them. */
import type { WeeklyReportConfig } from "./config.ts";
import { change, count, duration, money } from "./format.ts";
import type { FunnelStep, Metrics } from "./metrics.ts";

export const STEP_NAMES: Record<"en" | "es", Record<FunnelStep, string>> = {
  en: { new: "New", contacted: "Contacted", qualified: "Qualified", deal: "Deal", won: "Won" },
  es: { new: "Nuevo", contacted: "Contactado", qualified: "Interesado", deal: "Cotizado", won: "Ganado" },
};

const openDeals = (metrics: Metrics) => metrics.pipeline.reduce((total, stage) => total + stage.count, 0);

function openAmounts(metrics: Metrics) {
  const totals = new Map<string, number>();
  for (const { amounts } of metrics.pipeline) {
    for (const { currency, amount } of amounts) totals.set(currency, (totals.get(currency) ?? 0) + amount);
  }
  return [...totals].map(([currency, amount]) => ({ currency, amount }));
}

/** Five lines: leads, speed, sales, team and what needs attention. */
export function summaryLines(metrics: Metrics, config: WeeklyReportConfig): string[] {
  const es = config.language === "es";
  const { leads, response, won, lost, team, forgotten } = metrics;
  const [source] = leads.bySource;
  const delta = change(leads.total, leads.previous);
  const versus =
    delta === undefined ? "" : es ? ` (${Math.abs(delta)}% ${delta >= 0 ? "más" : "menos"} que la semana anterior)` : ` (${delta >= 0 ? "+" : ""}${delta}% vs the week before)`;

  const first =
    leads.total === 0 || !source
      ? es
        ? `No llegaron clientes nuevos (${leads.previous} la semana anterior).`
        : `No new leads this week (${leads.previous} the week before).`
      : es
        ? `${count(leads.total, "cliente nuevo", "clientes nuevos")}${versus}; la mayoría llegó por ${source.source} (${source.count}).`
        : `${count(leads.total, "new lead", "new leads")}${versus}; most came from ${source.source} (${source.count}).`;

  const person = response.personMedianMinutes;
  const bySomeone = es
    ? person === null
      ? "nadie del equipo los ha atendido todavía"
      : `una persona los atiende en ${duration(person, "es")}`
    : person === null
      ? "nobody on the team has acted yet"
      : `${duration(person, "en")} until a person acts`;
  const second =
    response.medianMinutes === null
      ? es
        ? `Ningún cliente nuevo tiene respuesta (${response.unanswered}).`
        : `No new lead has been answered (${response.unanswered}).`
      : es
        ? `La primera respuesta sale en ${duration(response.medianMinutes, "es")}; ${bySomeone}. Sin respuesta: ${response.unanswered}.`
        : `First answer in ${duration(response.medianMinutes, "en")} (median); ${bySomeone}. Unanswered: ${response.unanswered}.`;

  const third = es
    ? `Ventas ganadas: ${won.count} por ${money(won.amounts, "es")}; perdidas: ${lost.count} por ${money(lost.amounts, "es")}.`
    : `Won ${count(won.count, "deal", "deals")} for ${money(won.amounts, "en")}; lost ${lost.count} for ${money(lost.amounts, "en")}.`;

  const top = team.find((row) => row.userId !== null && row.won > 0);
  const open = openDeals(metrics);
  const fourth = top
    ? es
      ? `${top.name} fue quien más vendió: ${top.won} por ${money(top.wonAmounts, "es")}.`
      : `${top.name} closed the most: ${top.won} for ${money(top.wonAmounts, "en")}.`
    : es
      ? `Nadie cerró ventas esta semana; hay ${open} abiertas por ${money(openAmounts(metrics), "es")}.`
      : `Nobody closed a deal this week; ${open} open for ${money(openAmounts(metrics), "en")}.`;

  const waiting = forgotten.waiting;
  const fifth =
    forgotten.total === 0
      ? es
        ? "Ningún cliente está sin atender."
        : "No lead is being neglected."
      : es
        ? `${count(forgotten.total, "cliente sin atender", "clientes sin atender")}${waiting > 0 ? `; esperan tu respuesta: ${waiting}` : ""}.`
        : `${count(forgotten.total, "forgotten lead", "forgotten leads")}${waiting > 0 ? `; waiting for your reply: ${waiting}` : ""}.`;

  return [first, second, third, fourth, fifth];
}

/** The three most urgent things to do, most urgent first. */
export function recommendationLines(metrics: Metrics, config: WeeklyReportConfig): string[] {
  const es = config.language === "es";
  const { leads, response, lost, won, forgotten, funnel } = metrics;
  const target = config.responseTargetMinutes;
  const found: string[] = [];
  const add = (english: string, spanish: string) => found.push(es ? spanish : english);

  if (forgotten.waiting > 0) {
    add(
      `Today, reply to whoever wrote back and got nothing (${forgotten.waiting}).`,
      `Contesta hoy a quien te escribió y sigue esperando (${forgotten.waiting}).`,
    );
  }
  const quiet = forgotten.total - forgotten.waiting;
  if (quiet > 0) {
    add(
      `Call the leads with no activity for ${config.forgotten.idleDays}+ days (${quiet}), oldest first.`,
      `Llama a los clientes con ${config.forgotten.idleDays} días o más sin noticias (${quiet}), empezando por el más antiguo.`,
    );
  }
  if (response.unanswered > 0) {
    add(
      `Answer every new lead within ${target} minutes; still without an answer: ${response.unanswered}.`,
      `Responde a cada cliente nuevo en menos de ${target} minutos; falta responder: ${response.unanswered}.`,
    );
  } else if ((response.medianMinutes ?? 0) > target) {
    add(
      `Answer every new lead within ${target} minutes; this week the median was ${duration(response.medianMinutes, "en")}.`,
      `Responde a cada cliente nuevo en menos de ${target} minutos; esta semana lo normal fue ${duration(response.medianMinutes, "es")}.`,
    );
  }
  const drop = change(leads.total, leads.previous);
  if (drop !== undefined && drop <= -20) {
    const source = [...leads.bySource].sort((a, b) => a.count - a.previous - (b.count - b.previous))[0]?.source ?? "?";
    add(
      `New leads fell from ${leads.previous} to ${leads.total}: check the ads and forms behind ${source}.`,
      `Los clientes nuevos bajaron de ${leads.previous} a ${leads.total}: revisa los anuncios y formularios de ${source}.`,
    );
  }
  if (lost.count > 0 && lost.count >= won.count) {
    add(
      `Write down why each lost deal was lost (${lost.count} this week) and fix the most common reason.`,
      `Anota por qué se perdió cada venta (${lost.count} esta semana) y corrige lo que más se repite.`,
    );
  }
  // The weakest step, only when there are enough leads for the percentage to mean something.
  const weakest = funnel.steps
    .flatMap((step, index) => {
      const before = funnel.steps[index - 1];
      return before && step.fromPrevious !== null && before.count >= 5 ? [{ step, before, percent: step.fromPrevious }] : [];
    })
    .sort((a, b) => a.percent - b.percent)[0];
  if (weakest && weakest.percent < 60) {
    const names = STEP_NAMES[config.language];
    add(
      `Only ${weakest.percent}% go from ${names[weakest.before.step]} to ${names[weakest.step.step]} (last ${funnel.days} days): review that step.`,
      `Solo ${weakest.percent}% pasa de ${names[weakest.before.step]} a ${names[weakest.step.step]} (últimos ${funnel.days} días): revisa ese paso.`,
    );
  }
  const open = openDeals(metrics);
  if (open > 0) {
    add(
      `Give each open deal a next step with a date (${open} open, ${money(openAmounts(metrics), "en")}).`,
      `Ponle fecha al siguiente paso de cada venta abierta (${open} abiertas, ${money(openAmounts(metrics), "es")}).`,
    );
  }
  const [best] = leads.bySource;
  if (best) {
    add(
      `${best.source} brings the most leads: make sure those are answered first.`,
      `${best.source} trae más clientes: atiende esos primero.`,
    );
  }
  add("Ask this week's happy customers for a review or a referral.", "Pide una reseña o una recomendación a los clientes contentos de la semana.");
  add(`Keep answering new leads within ${target} minutes.`, `Sigue respondiendo a los clientes nuevos en menos de ${target} minutos.`);
  add("Check that every lead has a salesperson assigned.", "Revisa que cada cliente tenga un vendedor.");
  return found.slice(0, 3);
}
