/**
 * The page of the 15 modules: one content, two languages, plain HTML. The main page of the site is the
 * live demo (docs/site/index.html and docs/site/app), which is written by hand.
 * Change the links and the videos here, then run `npm run site`.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";

/** Your profile. HIRE in docs/site/app/app.js has to be the same address: a test checks it. */
export const UPWORK_LINK = "https://www.upwork.com/" as string;
/**
 * One video per module, by folder name: { "lead-capture": "https://…" }.
 * Until it has a real address the card says it is coming.
 */
export const VIDEOS: Readonly<Record<string, string>> = {};

const REPO = "https://github.com/JohnnyRomo5454/AI-automation";

export type Language = "en" | "es";
type Text = Readonly<Record<Language, string>>;

interface Module {
  slug: string;
  title: Text;
  does: Text;
  ai: Text;
}

const t = (en: string, es: string): Text => ({ en, es });
const m = (slug: string, title: Text, does: Text, ai: Text): Module => ({ slug, title, does, ai });

export const GROUPS: readonly { title: Text; modules: readonly Module[] }[] = [
  {
    title: t("Capture and answer", "Captar y responder"),
    modules: [
      m("lead-capture", t("Lead capture", "Captura de leads"), t("Web forms and Facebook Lead Ads land in your CRM, without duplicates, with a salesperson.", "Formularios web y Facebook Lead Ads entran a tu CRM, sin duplicados y con vendedor."), t("Scores each lead hot, warm or cold.", "Califica cada lead: caliente, tibio o frío.")),
      m("instant-reply", t("Instant reply", "Respuesta inmediata"), t("Every new lead is answered in under a minute, by email or WhatsApp.", "Cada lead nuevo recibe respuesta en menos de un minuto, por correo o WhatsApp."), t("Writes the reply in English or Spanish.", "Redacta la respuesta en inglés o español.")),
      m("whatsapp-ai-bot", t("WhatsApp assistant", "Asistente de WhatsApp"), t("Answers your FAQ, qualifies, books a free time and hands over to a person.", "Responde tus preguntas frecuentes, califica, agenda un horario libre y pasa a una persona."), t("Understands free messages; answers are your own texts.", "Entiende mensajes libres; las respuestas son tus textos.")),
      m("ai-lead-agent", t("AI lead agent", "Agente de IA para leads"), t("Reads a lead, scores it, creates tasks and notes, inside fixed limits and with a log.", "Lee un lead, lo califica, crea tareas y notas, con límites fijos y registro."), t("Chooses the next step; code checks every one.", "Elige el siguiente paso; el código revisa cada uno.")),
    ],
  },
  {
    title: t("Sell and serve", "Vender y atender"),
    modules: [
      m("follow-up", t("Follow-up", "Seguimiento"), t("Sequences that stop when the person replies, and alerts for forgotten leads.", "Secuencias que se detienen cuando la persona responde, y alertas de leads olvidados."), t("Personalizes each message.", "Personaliza cada mensaje.")),
      m("appointments", t("Appointments", "Citas"), t("Cal.com and Calendly bookings, reminders, and a way back after a no-show.", "Reservas de Cal.com y Calendly, recordatorios y reagendado cuando no llegan."), t("Briefs the salesperson before the meeting.", "Prepara al vendedor antes de la reunión.")),
      m("cold-reactivation", t("Cold lead reactivation", "Reactivación de leads fríos"), t("One careful message to old leads, with a daily limit and a task when they answer.", "Un mensaje cuidado a leads antiguos, con límite diario y tarea cuando contestan."), t("Finds what stopped them and writes for it.", "Detecta qué los frenó y escribe según eso.")),
      m("google-reviews", t("Google reviews", "Reseñas de Google"), t("Asks for the review after the job and brings unhappy customers to your team.", "Pide la reseña al terminar el trabajo y lleva a tu equipo a quien no quedó contento."), t("Drafts replies; a person publishes.", "Redacta respuestas; una persona publica.")),
    ],
  },
  {
    title: t("Get paid", "Cobrar"),
    modules: [
      m("deal-to-invoice", t("Deal to invoice", "Del trato a la factura"), t("A won deal becomes a numbered PDF invoice or contract, emailed to the customer.", "Un trato ganado se vuelve factura o contrato en PDF, numerado y enviado al cliente."), t("Summarizes the scope; never touches amounts.", "Resume el alcance; nunca toca montos.")),
      m("collections", t("Collections", "Cobranza"), t("Reminders that rise in tone and stop the moment the invoice is paid.", "Recordatorios que suben de tono y se detienen en cuanto se paga."), t("Writes each reminder; rules decide when.", "Escribe cada recordatorio; las reglas deciden cuándo.")),
      m("payment-verification", t("Payment verification", "Verificación de pagos"), t("Transfer receipts are approved, sent to review or rejected, and reused ones are caught.", "Los comprobantes se aprueban, van a revisión o se rechazan, y se detectan los repetidos."), t("Reads the receipt; fixed rules decide.", "Lee el comprobante; deciden reglas fijas.")),
    ],
  },
  {
    title: t("Run the team", "Dirigir el equipo"),
    modules: [
      m("weekly-report", t("Weekly report", "Reporte semanal"), t("Leads, speed, sales and forgotten leads in the owner's inbox every Monday.", "Leads, rapidez, ventas y leads olvidados en el correo del dueño cada lunes."), t("Words the summary; numbers are counted by code.", "Redacta el resumen; los números los cuenta el código.")),
      m("staff-hours", t("Staff hours", "Horas del personal"), t("Workers send hours by message, confirm them, and pay is calculated.", "El personal envía sus horas por mensaje, las confirma y se calcula el pago."), t("Understands messages like “8h on Main St”.", "Entiende mensajes como «8h en Main St».")),
      m("conversation-summaries", t("Call and email summaries", "Resúmenes de llamadas y correos"), t("Each conversation becomes a CRM note, tasks with dates and an alert if the customer is upset.", "Cada conversación se vuelve nota en el CRM, tareas con fecha y alerta si el cliente está molesto."), t("Summarizes and lists next steps.", "Resume y lista los próximos pasos.")),
      m("crm-cleanup", t("CRM clean-up", "Limpieza del CRM"), t("A dry-run report of duplicates and bad data; nothing changes until you approve.", "Un reporte de duplicados y datos malos; nada cambia hasta que lo apruebes."), t("Suggests missing fields.", "Sugiere los campos que faltan.")),
    ],
  },
];

const PROBLEMS: readonly (readonly [Text, Text])[] = [
  [t("Leads wait hours for an answer", "Los leads esperan horas"), t("By the time someone replies, they have called another company.", "Cuando alguien contesta, ya llamaron a otra empresa.")],
  [t("Nobody follows up", "Nadie da seguimiento"), t("Quotes are sent once and forgotten in the pipeline.", "Las cotizaciones se envían una vez y se olvidan en el embudo.")],
  [t("Appointments are missed", "Se pierden citas"), t("No reminder, no new time offered, no task for anyone.", "Sin recordatorio, sin nuevo horario y sin tarea para nadie.")],
  [t("Invoices stay unpaid", "Las facturas no se pagan"), t("Chasing payments is awkward, so it happens late or never.", "Cobrar incomoda, así que se hace tarde o nunca.")],
  [t("The CRM is a mess", "El CRM es un desorden"), t("Duplicates, missing phones and notes nobody writes.", "Duplicados, teléfonos que faltan y notas que nadie escribe.")],
  [t("The owner flies blind", "El dueño decide a ciegas"), t("Sales numbers take an afternoon to put together.", "Juntar los números de ventas toma una tarde.")],
];

const STEPS: readonly (readonly [Text, Text])[] = [
  [t("Map your process", "Mapear tu proceso"), t("A short call: where leads come from, who does what, what gets lost.", "Una llamada corta: de dónde llegan los leads, quién hace qué y qué se pierde.")],
  [t("Show it with demo data", "Probarlo con datos de muestra"), t("You see the automation working before connecting anything of yours.", "Ves la automatización funcionando antes de conectar algo tuyo.")],
  [t("Connect and test", "Conectar y probar"), t("Your CRM, your messages and your rules, checked with test records first.", "Tu CRM, tus mensajes y tus reglas, probados primero con registros de prueba.")],
  [t("Launch and hand over", "Lanzar y entregar"), t("Documentation, limits and alerts, so your team knows what it does and when to step in.", "Documentación, límites y alertas, para que tu equipo sepa qué hace y cuándo intervenir.")],
];

const UI = {
  title: t("AI Automation for CRM & Business Processes", "Automatización con IA para CRM y procesos de empresa"),
  description: t("Johnny Romo builds AI automations that answer leads, follow up, collect payments and keep the CRM clean.", "Johnny Romo crea automatizaciones con IA que responden leads, dan seguimiento, cobran y mantienen limpio el CRM."),
  lead: t("Answer every lead, follow up on time, get paid and keep your CRM clean — with automations you can see working before you buy.", "Responde cada lead, da seguimiento a tiempo, cobra y mantén limpio tu CRM, con automatizaciones que ves funcionando antes de contratar."),
  hire: t("Hire me on Upwork", "Contrátame en Upwork"),
  live: t("Try the live demo", "Probar la demo en vivo"),
  skip: t("Skip to content", "Saltar al contenido"),
  navProblems: t("Problems", "Problemas"),
  navModules: t("Modules", "Módulos"),
  navProcess: t("How I work", "Cómo trabajo"),
  navTools: t("Integrations", "Integraciones"),
  other: t("Español", "English"),
  flow: t("Example: what happens when a lead arrives", "Ejemplo: qué pasa cuando llega un lead"),
  flow1: t("New lead from your web form", "Nuevo lead desde tu formulario"),
  flow2: t("AI scores it: hot", "La IA lo califica: caliente"),
  flow3: t("Reply sent in seconds", "Respuesta enviada en segundos"),
  flow4: t("Urgent task for the salesperson", "Tarea urgente para el vendedor"),
  problems: t("Problems I solve", "Problemas que resuelvo"),
  modules: t("Ready-made modules", "Módulos listos"),
  modulesLead: t("Each one comes with tests, a one-command demo and an n8n flow, plus build guides for Make and GoHighLevel.", "Cada uno trae pruebas, una demo de un comando y un flujo de n8n, además de guías para Make y GoHighLevel."),
  ai: t("AI", "IA"),
  details: t("Details and demo", "Detalles y demo"),
  video: t("1-minute video", "Video de 1 minuto"),
  videoSoon: t("Video coming soon", "Video pronto"),
  process: t("How I work", "Cómo trabajo"),
  tools: t("CRMs and AI models", "CRM y modelos de IA"),
  crms: t("CRMs", "CRM"),
  ais: t("AI models", "Modelos de IA"),
  also: t("Automation and channels", "Automatización y canales"),
  light: t("Airtable or Google Sheets as a light CRM", "Airtable o Google Sheets como CRM ligero"),
  honest: t("Adapters are tested with simulated responses, not yet on live accounts. Connecting and checking your own account is part of the setup.", "Los adaptadores están probados con respuestas simuladas, todavía no en cuentas reales. Conectar y revisar tu cuenta es parte de la instalación."),
  ctaTitle: t("Have a process that eats your team's time?", "¿Un proceso le quita tiempo a tu equipo?"),
  ctaText: t("Tell me how it works today and I will show you what can run on its own.", "Cuéntame cómo funciona hoy y te muestro qué puede hacerse solo."),
  code: t("Source code on GitHub", "Código en GitHub"),
  demoNote: t("All names and data shown are invented.", "Todos los nombres y datos mostrados son inventados."),
} as const;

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
  const hire = (extra = ""): string => `<a class="button${extra}" href="${escape(UPWORK_LINK)}">${say(UI.hire)}</a>`;

  const card = (module: Module): string => {
    const video = VIDEOS[module.slug];
    const readme = `${REPO}/blob/main/modulos/${module.slug}/README${language === "es" ? ".es" : ""}.md`;
    return `          <li class="card">
            <h4>${say(module.title)}</h4>
            <p>${say(module.does)}</p>
            <p class="ai"><span>${say(UI.ai)}</span> ${say(module.ai)}</p>
            <p class="links">
              <a href="${readme}">${say(UI.details)}<span class="visually-hidden">: ${say(module.title)}</span></a>
              ${video ? `<a href="${escape(video)}">▶ ${say(UI.video)}<span class="visually-hidden">: ${say(module.title)}</span></a>` : `<span class="soon" data-video="[VIDEO_LINK]">▶ ${say(UI.videoSoon)}</span>`}
            </p>
          </li>`;
  };

  return `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Johnny Romo — ${say(UI.title)}</title>
  <meta name="description" content="${say(UI.description)}">
  <meta property="og:title" content="${say(UI.title)}">
  <meta property="og:description" content="${say(UI.description)}">
  <meta property="og:type" content="website">
  <link rel="alternate" hreflang="${next}" href="${page.other}">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%234f46e5'/%3E%3Cpath d='M9 17l5 5 9-12' stroke='white' stroke-width='3.5' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
  <link rel="stylesheet" href="${page.assets}styles.css">
</head>
<body>
  <a class="skip" href="#main">${say(UI.skip)}</a>
  <header class="top">
    <div class="wrap bar">
      <a class="brand" href="./">Johnny Romo</a>
      <nav aria-label="${language === "en" ? "Sections" : "Secciones"}">
        <a href="#problems">${say(UI.navProblems)}</a>
        <a href="#modules">${say(UI.navModules)}</a>
        <a href="#process">${say(UI.navProcess)}</a>
        <a href="#tools">${say(UI.navTools)}</a>
      </nav>
      <a class="language" href="${page.other}" lang="${next}" hreflang="${next}">${say(UI.other)}</a>
    </div>
  </header>
  <main id="main">
    <section class="hero">
      <div class="wrap split">
        <div>
          <h1>${say(UI.title)}</h1>
          <p class="lead">${say(UI.lead)}</p>
          <p class="actions">${hire()} <a class="button ghost" href="${language === "en" ? "../" : "../../#es"}">${say(UI.live)}</a></p>
        </div>
        <figure class="flow">
          <figcaption>${say(UI.flow)}</figcaption>
          <ol>
            <li>${say(UI.flow1)}</li>
            <li>${say(UI.flow2)}</li>
            <li>${say(UI.flow3)}</li>
            <li>${say(UI.flow4)}</li>
          </ol>
        </figure>
      </div>
    </section>

    <section id="problems" class="wrap">
      <h2>${say(UI.problems)}</h2>
      <ul class="grid wide">
${PROBLEMS.map(([title, text]) => `        <li class="card plain"><h3>${say(title)}</h3><p>${say(text)}</p></li>`).join("\n")}
      </ul>
    </section>

    <section id="modules" class="band">
      <div class="wrap">
        <h2>${say(UI.modules)}</h2>
        <p class="intro">${say(UI.modulesLead)}</p>
${GROUPS.map((group) => `        <h3 class="group">${say(group.title)}</h3>\n        <ul class="grid">\n${group.modules.map(card).join("\n")}\n        </ul>`).join("\n")}
      </div>
    </section>

    <section id="process" class="wrap">
      <h2>${say(UI.process)}</h2>
      <ol class="steps">
${STEPS.map(([title, text]) => `        <li><h3>${say(title)}</h3><p>${say(text)}</p></li>`).join("\n")}
      </ol>
    </section>

    <section id="tools" class="wrap">
      <h2>${say(UI.tools)}</h2>
      <div class="tools">
        <div><h3>${say(UI.crms)}</h3><ul class="chips"><li>HubSpot</li><li>GoHighLevel</li><li>Pipedrive</li><li>Zoho CRM</li><li>Salesforce</li><li>${say(UI.light)}</li></ul></div>
        <div><h3>${say(UI.ais)}</h3><ul class="chips"><li>Claude</li><li>OpenAI</li><li>Gemini</li></ul></div>
        <div><h3>${say(UI.also)}</h3><ul class="chips"><li>n8n</li><li>Make</li><li>WhatsApp Business</li><li>Email</li><li>Slack</li><li>Cal.com</li><li>Calendly</li></ul></div>
      </div>
      <p class="note">${say(UI.honest)}</p>
    </section>

    <section class="cta">
      <div class="wrap">
        <h2>${say(UI.ctaTitle)}</h2>
        <p>${say(UI.ctaText)}</p>
        <p class="actions">${hire(" light")}</p>
      </div>
    </section>
  </main>
  <footer class="wrap">
    <p><a href="${REPO}">${say(UI.code)}</a> · ${say(UI.demoNote)}</p>
  </footer>
</body>
</html>
`;
}
