/**
 * The page of the 15 automations: one content, two languages, plain HTML that also reads well without scripts.
 * The main page of the site is the live demo (docs/site/index.html and docs/site/app), which is written by hand.
 * Change the texts here, then run `npm run site`.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import { AUTOMATIONS, type Automation, type Piece } from "./automations.ts";

/** Where people write to you: the contact section of the portfolio. */
export const CONTACT_LINK = "https://johnnyromo5454.github.io/#hire";

export type Language = "en" | "es";
export type Text = Readonly<Record<Language, string>>;

const t = (en: string, es: string): Text => ({ en, es });

const UI = {
  title: t("15 AI automations for your CRM", "15 automatizaciones con IA para tu CRM"),
  heading: t("Fifteen automations. Pick one and see what it does.", "Quince automatizaciones. Toca una y mira lo que hace."),
  description: t(
    "See what each automation writes and does: answers to leads, follow-ups, appointments, invoices, collections and weekly reports.",
    "Mira lo que escribe y hace cada automatización: respuestas a clientes, seguimientos, citas, facturas, cobranza y reportes de la semana.",
  ),
  live: t("Try the demo", "Probar la demo"),
  other: t("Español", "English"),
  list: t("The 15 automations", "Las 15 automatizaciones"),
  ai: t("AI", "IA"),
  you: t("Your turn", "Te toca a ti"),
  works: t("They work with what you already use", "Funcionan con lo que ya usas"),
  honest: t(
    "Every connection is tested with simulated answers. Connecting yours and checking it together is part of the work.",
    "Cada conexión está probada con respuestas simuladas. Conectar la tuya y revisarla juntos es parte del trabajo.",
  ),
  invented: t("Acme Roofing and its customers are invented.", "Acme Roofing y sus clientes son inventados."),
  ask: t("Which one would save you the most work?", "¿Cuál te quitaría más trabajo?"),
  start: t("Tell me, and we start with that one.", "Dímelo y empezamos por esa."),
  hire: t("Contact me", "Contáctame"),
  others: t("Try another demo", "Prueba otra demo"),
} as const;

/** The other demos of the portfolio, on the same site. */
const DEMOS: readonly (readonly [string, Text])[] = [
  ["/operations/", t("AI operations center", "Centro de operaciones con IA")],
  ["/agents/", t("AI agents", "Agentes de IA")],
  ["/cotizador/", t("AI quotes", "Cotizaciones con IA")],
  ["/ask/", t("Ask your business", "Pregúntale a tu negocio")],
  ["/crew/", t("Crew app", "App para tu equipo")],
];

const TOOLS = ["HubSpot", "GoHighLevel", "Pipedrive", "Zoho CRM", "Salesforce", "Airtable", "Google Sheets", "WhatsApp Business", "Cal.com", "Calendly", "Slack", "n8n", "Make", "Claude", "OpenAI", "Gemini"];

const escape = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Where each language lives, seen from the other. */
export const PAGES: Readonly<Record<Language, { file: string; assets: string; other: string }>> = {
  en: { file: "modules/index.html", assets: "", other: "es/" },
  es: { file: "modules/es/index.html", assets: "../", other: "../" },
};

/** Rules of src/core that the live demo runs in the browser, converted to JavaScript. */
export const SHARED: readonly { from: string; to: string }[] = [
  { from: "src/core/ai/text.ts", to: "docs/site/app/core/ai/text.js" },
  { from: "src/core/messaging/opt-out.ts", to: "docs/site/app/core/messaging/opt-out.js" },
];

export function browserCode(from: string): string {
  const source = readFileSync(new URL(`../../${from}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022, rewriteRelativeImportExtensions: true, verbatimModuleSyntax: true },
  });
  return `// Made from ${from} by "npm run site". Change that file, not this one.\n${outputText}`;
}

export function renderPage(language: Language): string {
  const say = (text: Text): string => escape(text[language]);
  const page = PAGES[language];
  const next: Language = language === "en" ? "es" : "en";

  const piece = (item: Piece, index: number): string => {
    const order = ` style="--n:${index}"`;
    switch (item.kind) {
      case "in":
        return `<p class="in"${order}><small>${say(item.who)}</small>${say(item.text)}</p>`;
      case "out":
        return `<p class="out"${order}>${item.who ? `<small>${say(item.who)}</small>` : ""}${say(item.text)}</p>`;
      case "step":
        return `<p class="step ${item.tone}"${order}><b>${say(item.what)}</b>${item.text ? `<span>${say(item.text)}</span>` : ""}${item.tone === "you" ? `<em>${say(UI.you)}</em>` : ""}</p>`;
      case "paper":
        return `<div class="paper"${order}><p><b>${say(item.title)}</b><span>${say(item.about)}</span></p><dl>${item.lines
          .map(([name, value]) => `<div><dt>${say(name)}</dt><dd>${say(value)}</dd></div>`)
          .join("")}</dl>${item.total ? `<p class="total"><span>${say(item.total[0])}</span><b>${say(item.total[1])}</b></p>` : ""}</div>`;
    }
  };

  const automation = ({ slug, title, does, ai, scene }: Automation): string => `          <li id="${slug}">
            <h3>${say(title)}</h3>
            <div class="scene">
              <p class="does">${say(does)}</p>
              <div class="play">
${scene.map((item, index) => `                ${piece(item, index)}`).join("\n")}
              </div>
              <p class="ai"><b>${say(UI.ai)}</b> ${say(ai)}</p>
            </div>
          </li>`;

  const base = "https://johnnyromo5454.github.io/AI-automation/modules/";
  return `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${say(UI.title)}, ${language === "en" ? "by" : "de"} Johnny Romo</title>
  <meta name="description" content="${say(UI.description)}">
  <meta name="theme-color" content="#0a1140">
  <meta property="og:title" content="${say(UI.title)}">
  <meta property="og:description" content="${say(UI.description)}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="https://johnnyromo5454.github.io/AI-automation/app/preview.jpg">
  <link rel="canonical" href="${base}${language === "es" ? "es/" : ""}">
  <link rel="alternate" hreflang="${next}" href="${page.other}">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%232440F0'/%3E%3Cpath d='M0 16h20' stroke='white' stroke-width='6'/%3E%3Ccircle cx='21' cy='16' r='6' fill='%23BAC3EF'/%3E%3C/svg%3E">
  <link rel="preload" href="${page.assets}../app/fonts/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="${page.assets}../app/fonts/hanken-grotesk.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${page.assets}styles.css">
  <script src="${page.assets}modules.js" type="module"></script>
</head>
<body>
  <header>
    <a class="name" href="/${language === "es" ? "#es" : "#en"}">Johnny Romo</a>
    <a href="${page.other}" lang="${next}" hreflang="${next}">${say(UI.other)}</a>
    <a class="button" href="${page.assets}../${language === "es" ? "#es" : "#en"}">${say(UI.live)}</a>
  </header>
  <main>
    <h1>${say(UI.heading)}</h1>
    <section class="show" aria-label="${say(UI.list)}">
      <ul class="list">
${AUTOMATIONS.map(
  ({ title, items }) => `        <li class="group"><h2>${say(title)}</h2>
          <ul>
${items.map(automation).join("\n")}
          </ul>
        </li>`,
).join("\n")}
      </ul>
      <div class="stage" hidden></div>
    </section>
    <section class="tools">
      <h2>${say(UI.works)}</h2>
      <ul>${TOOLS.map((tool) => `<li>${tool}</li>`).join("")}</ul>
      <p>${say(UI.honest)}</p>
    </section>
    <section class="ask">
      <h2>${say(UI.ask)}</h2>
      <p>${say(UI.start)}</p>
      <a class="button" href="${escape(CONTACT_LINK)}">${say(UI.hire)}</a>
    </section>
  </main>
  <footer>
    <nav aria-label="${say(UI.others)}"><b>${say(UI.others)}</b>${DEMOS.map(([path, name]) => `<a href="${path}${language === "es" ? "#es" : "#en"}">${say(name)}</a>`).join("")}</nav>
    <p>${say(UI.invented)}</p>
  </footer>
</body>
</html>
`;
}
