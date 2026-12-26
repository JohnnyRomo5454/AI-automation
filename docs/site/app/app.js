/* The screens of the demo. Nothing is saved or sent: it all lives in this page. */
import { REASON, SRC, TODAY, BIZ } from "./businesses.js";
import { CRMS, WHYLOST } from "./conversations.js";
import { both, cap, clockT, norm, plan, slotL } from "./assistant.js";
import { B, L, S, apply, by, customerSays, decide, fn, live, log, lose, move, newLead, on, ownerSays, still, sugs, t, tagOf, usd, valOf, waiting, whyT } from "./engine.js";

const $ = (s, e = document) => e.querySelector(s),
  $$ = (s, e = document) => [...e.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/* A phone or a narrow window. The styles have the same measure. */
const slim = matchMedia("(max-width:56.25em)"),
  small = () => slim.matches;
const pause = (ms) => new Promise((r) => setTimeout(r, still ? Math.min(ms, 40) : ms));
try {
  S.lang = (localStorage.getItem("crm-lang") ?? (navigator.language.startsWith("es") ? "es" : "en")) === "es" ? 1 : 0;
} catch {
  // Private windows can block storage: the page starts in English.
}
if (location.hash === "#es") S.lang = 1;
if (location.hash === "#en") S.lang = 0;

const WHATSAPP = "593983322890";
/* Freelance sites do not allow contact details before a contract. A link that ends in "?work" shows the
   demo without them, and the tab remembers it when it moves to other pages of the portfolio. */
const NO_CONTACT = (() => {
  const asked = new URLSearchParams(location.search).has("work");
  try {
    if (asked) sessionStorage.setItem("no-contact", "1");
    return asked || sessionStorage.getItem("no-contact") === "1";
  } catch {
    return asked;
  }
})();
const contact = (style) =>
  NO_CONTACT
    ? ""
    : `<a class="btn ${style}" href="https://wa.me/${WHATSAPP}?text=${encodeURIComponent(L("Hi Johnny, I saw your CRM demo.", "Hola Johnny, vi tu demo del CRM."))}" target="_blank" rel="noopener">${L("Message me on WhatsApp", "Escríbeme por WhatsApp")}</a>`;
/* The other demos live beside this one, on the same site */
const more = (path) => `${path}${NO_CONTACT ? "?work" : ""}`;
const maker = () => `<a href="${more("/")}">${L("Demo by Johnny Romo", "Demo de Johnny Romo")}</a>`;
const others = () =>
  `<nav class="oth" aria-label="${L("Other demos", "Otras demos")}"><b>${L("Try another demo", "Prueba otra demo")}</b>${[
    ["/operations/", ["AI operations center", "Centro de operaciones con IA"]],
    ["/agents/", ["AI agents", "Agentes de IA"]],
    ["/cotizador/", ["AI quotes", "Cotizaciones con IA"]],
    ["/ask/", ["Ask your business", "Pregúntale a tu negocio"]],
    ["/crew/", ["Crew app", "App para tu equipo"]],
  ]
    .map(([path, name]) => `<a href="${more(path)}${L("#en", "#es")}">${t(name)}</a>`)
    .join("")}</nav>`;

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  today: svg('<path d="M4 13h4l2 3h4l2-3h4M4 13l2.500-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>'),
  board: svg('<path d="M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z"/>'),
  cal: svg('<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>'),
  rep: svg('<path d="M5 20V11M12 20V4M19 20v-6"/>'),
  rules: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  conn: svg('<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>'),
  send: '<svg viewBox="0 0 24 24" aria-hidden="true" class="fill"><path d="M3 20.500 21.500 12 3 3.500v6.600L15 12 3 13.900z"/></svg>',
  x: svg('<path d="M7 7l10 10M17 7L7 17"/>'),
  back: svg('<path d="M14 6l-6 6 6 6"/>'),
};
const NAV = [
  ["today", ["Today", "Hoy"]],
  ["board", null],
  ["cal", ["Calendar", "Agenda"]],
  ["rep", ["Report", "Reporte"]],
  ["rules", ["Rules", "Reglas"]],
  ["conn", ["Your CRM", "Tu CRM"]],
];
const unit = (n) => t(B().w[n === 1 ? 0 : 1]);
const phoneOf = (l) => `555-01${String(10 + ((+l.id.slice(1) * 7) % 89)).padStart(2, "0")}`;

/* ---------- the frame ---------- */
let tt;
function toast(x) {
  const e = $("#toast");
  e.textContent = t(x);
  e.classList.add("on");
  clearTimeout(tt);
  tt = setTimeout(() => e.classList.remove("on"), 3600);
}
const frame = (main) => {
  const cur = S.view === "file" ? S.from || "today" : S.view;
  return `<aside><span class="co"><b class="d">${B().co}</b>${maker()}</span><nav aria-label="${L("Main", "Principal")}">${NAV.map(([k, n]) => `<button data-a="go" data-k="${k}" ${k === cur ? 'aria-current="page"' : ""}>${I[k]}<span>${n ? t(n) : t(B().w[2])}</span>${k === "today" ? '<b class="bdg"></b>' : ""}</button>`).join("")}</nav>
<div class="demo"><p>${L("Demo with sample data and a simulated AI", "Demo con datos inventados y una IA simulada")}</p><label>${L("See it for", "Verla para")}<select data-a="biz">${Object.entries(BIZ)
    .map(([k, b]) => `<option value="${k}" ${k === S.biz ? "selected" : ""}>${t(b.tab)}</option>`)
    .join("")}</select></label><div class="seg" role="group" aria-label="${L("Language", "Idioma")}"><button data-a="lang" data-k="0" aria-pressed="${!S.lang}">EN</button><button data-a="lang" data-k="1" aria-pressed="${!!S.lang}">ES</button></div></div></aside>
<main class="sheet v-${S.view}">${main}</main>`;
};
const VIEWS = {};
function go(v, o = {}) {
  if (S.view === "test" && v !== "test") S.sim = null;
  if (v === "file" && S.view !== "file") S.from = S.view === "test" ? "today" : S.view;
  Object.assign(S, { view: v, add: null, lose: null }, o);
  render();
  scrollTo(0, 0);
}
function render() {
  document.documentElement.lang = L("en", "es");
  document.body.dataset.b = S.biz;
  document.body.dataset.v = S.view;
  const v = VIEWS[S.view];
  $("#app").innerHTML = frame(v.html());
  v.start?.();
  badge();
}
const badge = () => {
  const n = waiting().length,
    e = $(".bdg");
  if (e) e.textContent = n || "";
};
on.change = () => {
  VIEWS[S.view].update?.();
  badge();
};
on.say = toast;

/* ---------- today: one line with every message of the day ---------- */
const FROM = 420,
  TO = 1140,
  pct = (m) => ((m - FROM) / (TO - FROM)) * 100;
const TOPICS = {
  roofing: [
    ["asked for the hours", "preguntó el horario"],
    ["booked a visit", "agendó una visita"],
    ["asked if you go to her area", "preguntó si van a su zona"],
    ["confirmed the visit", "confirmó su visita"],
    ["asked about the warranty", "preguntó por la garantía"],
    ["sent a photo of the roof", "envió una foto del techo"],
  ],
  clinic: [
    ["asked for the hours", "preguntó el horario"],
    ["booked an appointment", "agendó una cita"],
    ["moved the appointment", "cambió su cita"],
    ["confirmed the appointment", "confirmó su cita"],
    ["asked where to park", "preguntó dónde estacionar"],
    ["asked what to bring", "preguntó qué debe llevar"],
  ],
  agency: [
    ["asked for examples", "pidió ejemplos"],
    ["booked a call", "agendó una llamada"],
    ["asked how you work", "preguntó cómo trabajan"],
    ["confirmed the call", "confirmó la llamada"],
    ["asked about the contract", "preguntó por el contrato"],
    ["asked how long it takes", "preguntó cuánto demora"],
  ],
};
const PEOPLE = ["Lena", "Marco", "Julia", "Theo", "Rosa", "Ian", "Mila", "Oscar", "Ruth", "Leo", "Nora", "Hugo", "Elsa", "Dario", "Ines", "Paul", "Tess", "Igor", "Cora", "Adam", "Vera", "Luis", "Anya", "Joel"];
let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const k in BIZ) {
  const n = { roofing: 21, clinic: 25, agency: 14 }[k];
  // More at the start of the day and around noon, as in most offices
  BIZ[k].day = Array.from({ length: n }, (_, i) => ({ m: Math.round((i % 3 ? 470 : 690) + rnd() * (i % 3 ? 330 : 140)), who: PEOPLE[(i * 5 + n) % 24], x: TOPICS[k][Math.floor(rnd() * 6)] })).sort((a, b) => a.m - b.m);
}
const STEP = 20;
function dayDots() {
  const b = B(),
    all = [...b.day.map((d) => ({ ...d })), ...waiting().filter((l) => l.at).map((l) => ({ m: l.at, l }))].sort((x, y) => Math.floor(x.m / STEP) - Math.floor(y.m / STEP) || !!x.l - !!y.l || x.m - y.m),
    pile = {};
  return all.map((d) => {
    const c = Math.floor((d.m - FROM) / STEP);
    pile[c] = (pile[c] || 0) + 1;
    return { ...d, left: pct(FROM + (c + 0.5) * STEP), y: pile[c] - 1 };
  });
}
/* Two names that would touch: the one on the left goes up a line. The dots may still be growing, so nothing is measured on the screen. */
function apart(names) {
  const set = [];
  for (const s of names.reverse()) {
    const dot = s.parentNode,
      end = !small() && dot.classList.contains("e"),
      w = s.offsetWidth,
      l = dot.offsetLeft + (dot.offsetWidth - w) / (end ? 1 : 2);
    let y = dot.offsetTop;
    while (set.some((o) => l < o.r + 4 && l + w > o.l - 4 && Math.abs(y - o.y) < 27)) y -= 9;
    s.style.marginBottom = `${dot.offsetTop - y}px`;
    set.push({ l, r: l + w, y });
  }
}
function drawDay(first) {
  const box = $(".dots");
  if (!box) return;
  const ds = dayDots();
  let labels = 0;
  box.innerHTML = ds
    .map((d, i) => {
      const tip = d.l ? `${d.l.name}. ${t(REASON[d.l.wait])}` : `${t(clockT(d.m))}. ${d.who} ${t(d.x)}`;
      // The name of who wrote just now ends at the line of now: the other side is for the news.
      return `<button class="dot ${d.l ? "w" : ""} ${d.n ? "new" : ""} ${B().clock - d.m < 60 ? "e" : ""}" style="left:${d.left}%;--y:${d.y};--i:${first ? Math.round(d.left * 11) : 0}ms" ${d.l ? `data-a="pick" data-id="${d.l.id}"` : `data-a="none" data-i="${i}"`} data-tip="${esc(tip)}" aria-label="${esc(tip)}">${d.l && labels++ < 3 ? `<span>${esc(fn(d.l))}</span>` : ""}</button>`;
    })
    .join("");
  apart([...box.querySelectorAll("span")]);
  B().day.forEach((d) => (d.n = 0));
  // The line of now, and next to it who writes at this moment.
  $(".day").style.setProperty("--now", pct(B().clock) / 100);
}
let liveT = 0,
  liveN = 0;
/* While the page is open, somebody else writes from time to time and the assistant answers. */
function goLive() {
  clearInterval(liveT);
  liveN = 0;
  if (still) return;
  liveT = setInterval(() => {
    if (S.view !== "today" || document.hidden || liveN > 14) return;
    const b = B();
    b.clock += 1;
    const d = { m: b.clock, who: PEOPLE[Math.floor(rnd() * 24)], x: TOPICS[b.key][Math.floor(rnd() * 6)], n: 1 };
    b.day.push(d);
    liveN++;
    drawDay();
    head();
    const e = $(".tick");
    e.innerHTML = esc(`${d.who} ${t(d.x)}`);
    e.animate([{ opacity: 0, transform: "translateY(6px)" }, {}], { duration: 400, easing: "ease-out" });
    setTimeout(() => {
      if (!e.isConnected) return;
      e.innerHTML += ` <b>${L("Answered in 5 seconds", "Contestado en 5 segundos")}</b>`;
    }, 1300);
  }, 6500);
}
function head() {
  const w = waiting().length,
    n = B().day.length,
    h = $(".v-today h1");
  h.textContent = w
    ? w === 1
      ? L(`1 ${unit(1)} needs you`, `1 ${unit(1)} te necesita`)
      : L(`${w} ${unit(w)} need you`, `${w} ${unit(w)} te necesitan`)
    : L("Nobody needs you right now", "Nadie te necesita ahora");
  $(".v-today .sub").innerHTML = L(`The assistant answered the other <b>${n}</b> today, in 5 seconds each.`, `A los otros <b>${n}</b> de hoy los contestó el asistente, en 5 segundos cada uno.`);
}
const inbox = () => {
  const b = B(),
    w = waiting(),
    rest = live(b)
      .filter((l) => !l.wait && l.stage < 3)
      .sort((x, y) => (y.at || 0) - (x.at || 0))
      .slice(0, 6),
    row = (l) =>
      `<button class="row ${l.id === S.sel ? "sel" : ""}" data-a="pick" data-id="${l.id}"><i class="${l.wait ? "w" : ""}"></i><span><b>${esc(l.name)}</b><small>${esc(l.wait ? t(REASON[l.wait]) : t(l.need))}</small></span><time>${l.wait || l.at ? t(l.when || "") : ""}</time></button>`;
  return `${w.length ? `<h2 class="sm">${L("For you", "Para ti")}</h2>${w.map(row).join("")}` : ""}<h2 class="sm">${L("The assistant has these", "Los lleva el asistente")}</h2>${rest.map(row).join("")}<button class="all" data-a="go" data-k="board">${L("See all of them", "Ver todos")}</button>`;
};
VIEWS.today = {
  html() {
    if (!by(S.sel) || by(S.sel).lost) S.sel = (waiting()[0] || live(B())[0]).id;
    S.role = by(S.sel).auto ? "c" : "o";
    return `<header class="top"><div><h1></h1><p class="sub"></p></div><button class="btn pri" data-a="test">${L("Send a test message", "Enviar un mensaje de prueba")}</button></header>
<section class="day" aria-label="${L("Messages of today", "Mensajes de hoy")}"><div class="plot"><div class="dots"></div><i class="nowl"><span>${L("Now", "Ahora")}</span></i></div><div class="ax">${[8, 10, 12, 14, 16, 18].map((h) => `<span style="left:${pct(h * 60)}%">${t(clockT(h * 60))}</span>`).join("")}</div><p class="tick" aria-live="off">${L("Each dot is somebody who wrote today", "Cada punto es alguien que escribió hoy")}</p></section>
<section class="in"><div class="ls"></div><div class="ch">${chatHTML()}</div><div class="fc"></div></section>`;
  },
  start() {
    head();
    drawDay(true);
    this.update();
    goLive();
  },
  update() {
    head();
    drawDay();
    const y = $(".ls").scrollTop;
    $(".ls").innerHTML = inbox();
    $(".ls").scrollTop = y;
    fillChat();
    $(".fc").innerHTML = facts(by(S.sel), true);
  },
};

/* ---------- a customer ---------- */
function facts(l, short) {
  const b = B(),
    li = (a, x) => (x ? `<div><dt>${a}</dt><dd>${x}</dd></div>` : "");
  return `${l.wait ? `<div class="whyb"><b>${t(REASON[l.wait])}</b><p>${whyT(l)}</p></div>` : ""}${
    l.urgent.length && !l.lost ? `<div class="whyb q"><b>${L("Urgent", "Urgente")}</b><p>${l.urgent.map((u) => (u.q ? `<mark>${esc(u.q)}</mark>` : t(u.l))).join(" ")}</p></div>` : ""
  }<dl>${li(L("Wants", "Quiere"), esc(t(l.need)))}${li(L("Stage", "Etapa"), l.lost ? L("Lost", "Perdido") : t(b.stages[l.stage]))}${li(L("Worth", "Vale"), l.v ? usd(l.v) : "")}${li(cap(t(b.visit)), l.slot ? cap(t(slotL(l.slot))) : "")}${li(L("Came from", "Llegó por"), t(SRC[l.src]))}${li(L("Phone", "Teléfono"), phoneOf(l))}</dl>${short ? `<button class="btn" data-a="open" data-id="${l.id}">${L("Open the file", "Abrir la ficha")}</button>` : ""}`;
}
const chatHTML = () =>
  `<div class="chat"><div class="hd"></div><div class="ms" tabindex="0" aria-live="polite" aria-label="${L("Messages", "Mensajes")}"></div><div class="cm"><div class="sg"></div><form data-a="send"><input name="m" maxlength="300" autocomplete="off" enterkeyhint="send"><button class="snd" aria-label="${L("Send", "Enviar")}">${I.send}</button></form></div></div>`;
function bubbles(l) {
  return (
    l.msgs
      .map((x) => {
        const n = x.n;
        x.n = 0;
        return `<div class="bb ${{ c: "", a: "me", o: "ow" }[x.f]} ${n ? "nw" : ""}">${x.f === "a" ? `<small>${L("AI assistant", "Asistente de IA")}${x.k ? ", " + t(x.k) : ""}</small>` : x.f === "o" ? `<small>${L("You", "Tú")}</small>` : ""}${esc(t(x.x))}</div>`;
      })
      .join("") +
    (l.ctyp ? '<div class="ty cu"><i></i><i></i><i></i></div>' : "") +
    (l.typing ? '<div class="ty"><i></i><i></i><i></i></div>' : "")
  );
}
function fillChat() {
  const l = by(S.sel),
    c = $(".chat");
  if (!l || !c) return;
  if (l.wait) S.role = "o";
  const me = S.role === "o",
    first = esc(fn(l));
  $(".hd", c).innerHTML =
    `${S.view === "today" ? `<button class="nm" data-a="open" data-id="${l.id}">${esc(l.name)}</button>` : `<b>${esc(l.name)}</b>`}${l.lost || l.stop ? `<span class="st">${l.lost ? L("Closed as lost", "Cerrado como perdido") : L("Asked for no more messages", "Pidió no recibir más mensajes")}</span>` : `<button class="au" data-a="auto" role="switch" aria-checked="${l.auto}"><span>${L("Assistant", "Asistente")}</span><i></i></button>`}`;
  const m = $(".ms", c),
    end = m.dataset.id !== l.id || m.scrollHeight - m.scrollTop - m.clientHeight < 140;
  m.dataset.id = l.id;
  m.innerHTML =
    bubbles(l) +
    (l.wait === "yes" ? `<button class="btn pri win" data-a="win" data-id="${l.id}">${L("Mark as won", "Marcar como ganado")}</button>` : "") +
    (l.stop ? `<p class="sy">${L("The assistant will not write again.", "El asistente no volverá a escribir.")}</p>` : "");
  $(".sg", c).innerHTML =
    `<span>${me ? L(`Answer ${first} with`, `Contéstale a ${first}`) : L(`Write as ${first}, to try it`, `Escribe como ${first}, para probar`)}</span>` +
    (l.lost ? [] : sugs(l))
      .slice(0, me ? 2 : 3)
      .map((s) => `<button data-a="sug">${esc(t(s))}</button>`)
      .join("");
  const i = $(".cm input", c);
  i.placeholder = me ? L("Your answer", "Tu respuesta") : L(`Write as ${fn(l)}`, `Escribe como ${fn(l)}`);
  i.setAttribute("aria-label", i.placeholder);
  i.disabled = !!l.lost || (!!l.stop && me);
  if (end) m.scrollTop = m.scrollHeight;
}
function send(text) {
  const l = by(S.sel),
    x = text.trim();
  if (!x || l.typing || l.lost) return false;
  if (S.role === "o") {
    if (l.stop) return toast(["This customer asked for no more messages.", "Este cliente pidió no recibir más mensajes."]), false;
    ownerSays(B(), l, x);
    S.role = "o";
    on.change();
  } else customerSays(B(), l, x);
  return true;
}
VIEWS.file = {
  html() {
    const l = by(S.sel);
    S.lose = 0;
    S.role = l.auto ? "c" : "o";
    return `<header class="top"><div><button class="bk" data-a="go" data-k="${S.from || "today"}">${I.back}${L("Back", "Volver")}</button><h1>${esc(l.name)}</h1></div><div class="mn"></div></header>
<div class="sts" role="group" aria-label="${L("Stage", "Etapa")}"><i class="tr"><u></u></i>${B()
      .stages.map((s, i) => `<button data-a="stage" data-k="${i}"><i></i>${t(s)}</button>`)
      .join("")}</div><section class="fl"><div class="ch">${chatHTML()}</div><div class="fc"></div><div class="hs"></div></section>`;
  },
  start() {
    this.update();
  },
  update() {
    const l = by(S.sel);
    $(".sts .tr u").style.width = (l.lost ? 0 : (l.stage / 3) * 100) + "%";
    $$(".sts button").forEach((e, i) => {
      e.classList.toggle("dn", !l.lost && i <= l.stage);
      if (i === l.stage && !l.lost) e.setAttribute("aria-current", "step");
      else e.removeAttribute("aria-current");
    });
    $(".mn").innerHTML = l.lost
      ? `<button class="btn" data-a="back">${L("Bring it back", "Recuperarlo")}</button>`
      : `<button class="btn" data-a="urg">${l.urgent.length ? L("It is not urgent", "No es urgente") : L("Mark as urgent", "Marcar como urgente")}</button>${l.stage < 3 ? `<button class="btn" data-a="lose" aria-expanded="${!!S.lose}">${L("Mark as lost", "Marcar como perdido")}</button>` : ""}${S.lose && l.stage < 3 ? `<div class="pop"><b>${L("Why?", "¿Por qué?")}</b>${WHYLOST.map((w, i) => `<button data-a="lwhy" data-k="${i}">${t(w)}</button>`).join("")}</div>` : ""}`;
    $(".fc").innerHTML = facts(l);
    $(".hs").innerHTML =
      `<h2 class="sm">${L("What has happened", "Qué ha pasado")}</h2><ol>${l.hist.map((h, i) => `<li class="${h.fu ? "fu" : ""}"><time>${i && t(l.hist[i - 1].t) === t(h.t) ? "" : t(h.t)}</time><div>${esc(t(h.l))}${h.s ? `<small>${esc(t(h.s))}</small>` : ""}</div></li>`).join("")}</ol>`;
    fillChat();
  },
};

/* ---------- all the customers ---------- */
const hit = (l) => !S.q || norm([l.name, l.need].flat().join(" ")).includes(norm(S.q));
const card = (l) =>
  `<div class="card ${l.wait ? "w" : ""} ${l.lost ? "x" : ""}" data-id="${l.id}" data-a="open" role="button" tabindex="0" draggable="true"><b>${esc(l.name)}</b><p>${esc(l.wait ? t(REASON[l.wait]) : t(l.need))}</p><div><span class="${l.urgent.length && l.stage < 2 && !l.lost ? "u" : ""}">${t(tagOf(l))}</span><b>${l.lost ? "" : t(valOf(l))}</b></div></div>`;
VIEWS.board = {
  html: () =>
    `<header class="top"><div><h1>${t(B().w[2])}</h1><p class="sub"></p></div><input type="search" id="q" autocomplete="off" aria-label="${L("Search", "Buscar")}" placeholder="${L("Search by name", "Buscar por nombre")}" value="${esc(S.q)}"></header>
<div class="tabs"></div><div class="cols">${B()
      .stages.map((s, i) => `<section class="col" data-st="${i}" aria-label="${t(s)}"><header></header><div></div></section>`)
      .join("")}</div><section class="lost col" data-st="4"></section>`,
  start() {
    this.update(true);
  },
  update(first) {
    const b = B(),
      old = {};
    $$(".card").forEach((c) => (old[c.dataset.id] = c.getBoundingClientRect()));
    const all = live(b).filter(hit),
      open = all.filter((l) => l.stage < 3).reduce((a, l) => a + l.v, 0);
    const how = small() ? L("Tap a card to open it.", "Toca una tarjeta para abrirla.") : L("Drag a card to move it.", "Arrastra una tarjeta para moverla.");
    $(".v-board .sub").innerHTML = b.quoteStage ? L(`<b>${usd(open)}</b> waiting for an answer. ${how}`, `<b>${usd(open)}</b> esperando respuesta. ${how}`) : how;
    $$(".cols .col").forEach((c, i) => {
      const ls = all.filter((l) => l.stage === i).sort((x, y) => !!y.wait - !!x.wait),
        sum = ls.reduce((a, l) => a + l.v, 0);
      c.classList.toggle("cur", S.tab === i);
      c.firstChild.innerHTML = `<h2>${t(b.stages[i])}</h2><span>${ls.length}</span>${sum ? `<b>${usd(sum)}</b>` : ""}`;
      c.lastChild.innerHTML = ls.map(card).join("") || `<p class="nil">${S.q ? L("No matches", "Sin resultados") : L("Drop a card here", "Suelta una tarjeta aquí")}</p>`;
    });
    $(".tabs").innerHTML = b.stages.map((s, i) => `<button data-a="tab" data-k="${i}" aria-pressed="${S.tab === i}">${t(s)} <b>${all.filter((l) => l.stage === i).length}</b></button>`).join("");
    const lo = b.leads.filter((l) => l.lost && hit(l)),
      op = S.lostOpen || (S.q && lo.length);
    $(".lost").innerHTML = `<button class="lob" data-a="lost" aria-expanded="${!!op}">${L("Lost", "Perdidos")} <b>${lo.length}</b><em>${op ? L("Hide", "Ocultar") : L("Show", "Mostrar")}</em></button>${op ? `<div class="lg">${lo.map(card).join("")}</div>` : ""}`;
    if (first || still) return;
    $$(".card").forEach((c) => {
      const o = old[c.dataset.id],
        r = c.getBoundingClientRect(),
        dx = o ? o.left - r.left : 0,
        dy = o ? o.top - r.top : 0;
      if (!r.width || (o && Math.abs(dx) + Math.abs(dy) < 3)) return;
      c.animate(o ? [{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }] : [{ opacity: 0, transform: "scale(.94)" }, { opacity: 1 }], { duration: 480, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
  },
};

/* ---------- calendar ---------- */
VIEWS.cal = {
  html() {
    const b = B(),
      n = b.leads.filter((l) => l.slot && !l.lost).length,
      A0 = 540,
      A1 = 1080,
      y = (m) => ((m - A0) / (A1 - A0)) * 100;
    const cell = (d, m) => {
      const k = b.book[d + "-" + m],
        l = k && k !== "x" && by(k),
        pos = `style="top:${y(m)}%;height:${(75 / (A1 - A0)) * 100}%"`;
      if (l) return `<button class="ev ${S.fresh === l.id ? "nw" : ""} ${l.wait ? "w" : ""}" ${pos} data-a="open" data-id="${l.id}"><time>${t(clockT(m))}</time><b>${esc(l.name)}</b><small>${esc(t(l.need))}</small></button>`;
      if (d === 0 && m <= b.clock + 30) return "";
      return `<button class="ev ${k ? "bl" : "fr"}" ${pos} data-a="block" data-k="${d}-${m}" aria-pressed="${!!k}"><time>${t(clockT(m))}</time>${k ? L("Blocked", "Bloqueado") : L("Free", "Libre")}</button>`;
    };
    setTimeout(() => (S.fresh = null), 900);
    const title = b.key === "agency" ? L(`${n} calls this week`, `${n} llamadas esta semana`) : b.key === "clinic" ? L(`${n} appointments this week`, `${n} citas esta semana`) : L(`${n} visits this week`, `${n} visitas esta semana`);
    return `<header class="top"><div><h1>${title}</h1><p class="sub">${L("The assistant only offers the free times. Tap one to block it.", "El asistente solo ofrece los horarios libres. Toca uno para bloquearlo.")}</p></div></header>
<div class="wk"><div class="hrs">${[9, 10, 11, 12, 13, 14, 15, 16, 17].map((h) => `<span style="top:${y(h * 60)}%">${t(clockT(h * 60))}</span>`).join("")}</div>${TODAY.map((d, i) => `<section class="${i ? "" : "td"}"><h2>${t(d)}</h2><div>${b.times.map((m) => cell(i, m)).join("")}${i || b.clock > A1 ? "" : `<i class="nw2" style="top:${y(b.clock)}%"></i>`}</div></section>`).join("")}</div>`;
  },
};

/* ---------- report: every dot is a customer ---------- */
const bars = (q) => q.map(([s, v], i) => `<div class="br"><span>${t(s)}</span><i style="--w:${(v / q[0][1]) * 100}%;--d:${i * 90}ms"></i><b>${v}</b></div>`).join("");
VIEWS.rep = {
  html() {
    const b = B(),
      w = live(b).filter((l) => l.stage === 3),
      sum = w.reduce((a, l) => a + l.v, 0),
      src = SRC.map((s, i) => [s, b.leads.filter((l) => l.src === i).length]).sort((x, y) => y[1] - x[1]),
      lo = b.leads.filter((l) => l.lost),
      ws = WHYLOST.map((x) => [x, lo.filter((l) => t(l.lost) === t(x)).length])
        .filter((x) => x[1])
        .sort((x, y) => y[1] - x[1]),
      N = b.leads.length,
      at = (i) => b.leads.filter((l) => l.stage >= i).length;
    return `<header class="top"><div><h1 class="won">${esc(t(b.won(w.length, usd(sum))))}</h1><p class="sub">${N >= b.prev ? L(`${N} new customers, against ${b.prev} the month before.`, `${N} clientes nuevos; el mes pasado fueron ${b.prev}.`) : L(`${N} new customers this month.`, `${N} clientes nuevos este mes.`)}</p></div></header>
<section class="fun" aria-label="${b.stages.map((s, i) => t(s) + " " + at(i)).join(", ")}"><div class="fd"></div><div class="fh">${b.stages.map((s, i) => `<div><b data-n="${at(i)}">${at(i)}</b><span>${t(s)}</span><small>${i ? L(`${Math.round((at(i) / Math.max(at(i - 1), 1)) * 100)}% got here`, `Llegó el ${Math.round((at(i) / Math.max(at(i - 1), 1)) * 100)}%`) : L("Last 30 days", "Últimos 30 días")}</small></div>`).join("")}</div></section>
<section class="two"><div><h2>${L("Where they came from", "De dónde llegaron")}</h2>${bars(src)}</div><div>${lo.length ? `<h2>${L(`Why you lost ${lo.length}`, `Por qué perdiste ${lo.length}`)}</h2>${bars(ws)}` : ""}</div></section>${ask()}`;
  },
  /* Everybody starts in the first stage. Each one leaves a mark in the stages it passed, and stops where it is now. */
  async start() {
    const box = $(".fd"),
      ls = B().leads.slice().sort((x, y) => y.stage - x.stage || !!x.lost - !!y.lost),
      col = small() ? 4 : 7,
      at = (s, k) => `left:calc(${s * 25}% + ${k % col}*var(--d));bottom:calc(${Math.floor(k / col)}*var(--d))`,
      set = (e, s, k) => (e.style.cssText = at(s, k));
    box.style.setProperty("--r", Math.ceil(ls.length / col));
    box.innerHTML = ls.map((l, i) => `<button class="pt ${l.wait ? "w" : ""}" style="${at(0, i)}" data-a="open" data-id="${l.id}" data-tip="${esc(l.name)}. ${esc(l.lost ? t(l.lost) : t(l.need))}" aria-label="${esc(l.name)}"></button>`).join("");
    const pts = $$(".pt", box);
    for (let s = 1; s < 4; s++) {
      await pause(s === 1 ? 700 : 900);
      if (!box.isConnected) return;
      ls.forEach((l, i) => {
        if (l.stage < s) return;
        box.insertAdjacentHTML("afterbegin", `<i class="was" style="${at(s - 1, i)}"></i>`);
        set(pts[i], s, i);
        pts[i].style.transitionDelay = `${i * 22}ms`;
      });
    }
    await pause(1100);
    ls.forEach((l, i) => l.lost && pts[i].classList.add("gone"));
  },
};
const ask = () => (NO_CONTACT ? "" : `<section class="ask"><h2>${L("Want this for your business?", "¿Quieres esto en tu negocio?")}</h2><p>${L("I set it up with your CRM, your rules and your prices.", "Lo armo con tu CRM, tus reglas y tus precios.")}</p><div>${contact("pri")}<a href="${L("modules/", "modules/es/")}">${L("See the 15 automations", "Ver las 15 automatizaciones")}</a></div></section>`) + others();

/* ---------- rules ---------- */
const PASS = [
  ["price", ["Asks for a price", "Pide un precio"]],
  ["upset", ["Is upset", "Está molesto"]],
  ["unsure", ["Asks something it does not know", "Pregunta algo que el asistente no sabe"]],
];
function rulesHTML() {
  const b = B(),
    R = b.rules,
    chip = (a, k, l) => `<span class="chip">${esc(t(l))}<button data-a="${a}" data-k="${k}" aria-label="${L("Remove", "Quitar")}: ${esc(t(l))}">${I.x}</button></span>`,
    sw = (k, l, n) => `<button class="sw" role="switch" aria-checked="${R.can[k]}" data-a="can" data-k="${k}"><span><b>${l}</b><small>${n}</small></span><i></i></button>`,
    who = b.who.split(" ").slice(0, b.med ? 3 : 1).join(" "),
    miss = PASS.filter((p) => !R.pass.includes(p[0]));
  return `<section><h2>${L("The assistant can", "El asistente puede")}</h2>${sw("first", L("Answer the first message", "Contestar el primer mensaje"), L("In 5 seconds, at any hour", "En 5 segundos, a cualquier hora"))}${sw("book", { roofing: L("Book visits", "Agendar visitas"), clinic: L("Book appointments", "Agendar citas"), agency: L("Book calls", "Agendar llamadas") }[b.key], L(`Only in the free times of ${who}`, `Solo en los horarios libres de ${who}`))}${sw("remind", L("Send reminders", "Enviar recordatorios"), L("1 hour before", "1 hora antes"))}${sw("price", L("Give prices", "Dar precios"), R.can.price ? L("Only from your price list", "Solo de tu lista de precios") : L("Off: you answer those", "Apagado: eso lo contestas tú"))}</section>
<section><h2>${L("It is urgent when they mention", "Es urgente cuando mencionan")}</h2><div class="chs">${R.urgent.map((u, i) => chip("urx", i, u.l)).join("")}${S.add ? `<form class="ad" data-a="addw"><input name="w" maxlength="30" autocomplete="off" aria-label="${L("Word or phrase", "Palabra o frase")}" placeholder="${L("Word or phrase", "Palabra o frase")}"><button class="btn pri">${L("Add", "Añadir")}</button></form>` : `<button class="add" data-a="add">${L("Add", "Añadir")}</button>`}</div></section>
<section><h2>${L("It calls you when the customer", "Te llama a ti cuando el cliente")}</h2><div class="chs">${PASS.filter((p) => R.pass.includes(p[0]))
    .map((p) => chip("pax", p[0], p[1]))
    .join("")}<span class="chip lk">${L("Asks for a person", "Pide hablar con una persona")}</span>${b.med ? `<span class="chip lk">${L("Asks for medical advice", "Pide un consejo médico")}</span>` : ""}${miss.map((p) => `<button class="add" data-a="paa" data-k="${p[0]}">${L("Add", "Añadir")}: ${t(p[1]).toLowerCase()}</button>`).join("")}</div></section>`;
}
VIEWS.rules = {
  html: () =>
    `<header class="top"><div><h1>${L("You make the rules", "Tú pones las reglas")}</h1><p class="sub">${L("Change something, and see what the assistant would do with a message.", "Cambia algo y mira qué haría el asistente con un mensaje.")}</p></div></header><div class="ru"><div id="rl">${rulesHTML()}</div><section class="tp"><label for="ti">${L("Write like a customer", "Escribe como un cliente")}</label><textarea id="ti" maxlength="300">${esc(S.tryT ?? t(B().tryT))}</textarea><ol class="out" aria-live="polite"></ol><button class="btn pri" data-a="trysend">${L("Send it as a test message", "Enviarlo como mensaje de prueba")}</button></section></div>`,
  start() {
    lastTry = null;
    tryRules();
  },
};
/* What a plan means, step by step: [needs you, title, detail] */
function steps(p) {
  const o = [],
    mk = (q) => `<mark>${esc(q)}</mark>`;
  if (p.stop) return [[0, L("Stops writing", "Deja de escribir"), L("The customer asked for no more messages", "El cliente pidió no recibir más mensajes")]];
  o.push(p.urgent.length ? [0, L("Marks it as urgent", "Lo marca como urgente"), p.urgent.map((u) => mk(u.q)).join(" ")] : [0, L("It is not urgent", "No es urgente"), L("Nothing from your list", "Nada de tu lista")]);
  if (p.offer) o.push([0, L("Offers free times", "Ofrece horarios libres"), cap(p.offer.map((s) => t(slotL(s))).join(L(" or ", " o ")))]);
  else if (p.book) o.push([0, L("Books the time", "Agenda el horario"), cap(t(slotL(p.book)))]);
  else if (p.reply && !p.pass) o.push([0, L("Answers", "Contesta"), esc(t(p.reply))]);
  if (p.price && B().rules.can.price && p.offer) o.push([0, L("Gives the price", "Da el precio"), L("From your price list", "De tu lista de precios")]);
  if (p.pass) o.push([1, L("Calls you", "Te llama a ti"), t(REASON[p.pass])]);
  return o;
}
let lastTry;
function tryRules() {
  const e = $("#ti");
  if (!e) return;
  const x = e.value.trim(),
    h = x
      ? steps(plan(B(), null, x, B().clock))
          .map(([w, a, c], i) => `<li class="${w ? "w" : ""}" style="--n:${i}"><b>${a}</b><p>${c}</p></li>`)
          .join("")
      : "";
  if (h !== lastTry) $(".out").innerHTML = lastTry = h;
}
function ruled() {
  $("#rl").innerHTML = rulesHTML();
  tryRules();
}

/* ---------- your CRM ---------- */
VIEWS.conn = {
  html() {
    const b = B(),
      l = live(b).find((x) => x.v && x.slot && x.stage === 2) || live(b).find((x) => x.slot),
      c = CRMS[S.crm || 0],
      ls = l.msgs.filter((m) => m.f === "c").at(-1),
      rows = [
        [L("Who", "Quién"), esc(l.name), 0],
        [L("Wants", "Quiere"), esc(t(l.need)) + (l.v ? ", " + usd(l.v) : ""), 1],
        [L("Stage", "Etapa"), t(b.stages[l.stage]), 2],
        [L("The chat", "La conversación"), esc(t(ls.x)), 3],
        [cap(t(b.visit)), cap(t(slotL(l.slot))), 4],
      ];
    return `<header class="top"><div><h1>${L("It works with the CRM you use", "Funciona con el CRM que usas")}</h1><p class="sub">${L("Your team stays in the same place, and everything is saved there.", "Tu equipo sigue en el mismo lugar y todo queda guardado ahí.")}</p></div></header>
<div class="crs" role="group" aria-label="CRM">${CRMS.map((x, i) => `<button data-a="crm" data-k="${i}" aria-pressed="${(S.crm || 0) === i}">${x[0]}</button>`).join("")}</div>
<div class="mp"><div class="side"><h2>${L("The assistant", "El asistente")}</h2>${rows.map((x) => `<div><small>${x[0]}</small><b>${x[1]}</b></div>`).join("")}</div><div class="wires" aria-hidden="true">${rows.map((_, i) => `<i style="--d:${i * 0.35}s"></i>`).join("")}</div><div class="side to"><h2>${c[0]}</h2>${rows.map((x, i) => `<div style="--n:${i}"><small>${c[1 + S.lang][x[2]]}</small><b>${x[1]}</b></div>`).join("")}</div></div>
<p class="note">${L("Nothing is connected in this demo. These 7 connections are built and tested with simulated responses, and each one is checked with your account before it goes live.", "En esta demo no hay nada conectado. Estas 7 conexiones están hechas y probadas con respuestas simuladas, y cada una se revisa con tu cuenta antes de activarla.")}</p>${ask()}`;
  },
};

/* ---------- a test message: the phone of the customer, and what happens in the CRM ---------- */
const TILES = () => [
  ["save", L("Saves it", "Lo guarda")],
  ["read", L("Reads it", "Lo lee")],
  ["reply", L("Answers", "Contesta")],
  ["end", L("Books, or calls you", "Agenda, o te llama")],
];
VIEWS.test = {
  html: () =>
    `<header class="top"><div><button class="bk" data-a="go" data-k="today">${I.back}${L("Back", "Volver")}</button><h1>${L("Write like a customer", "Escribe como un cliente")}</h1></div></header><div class="ts"><div class="st"><div class="d3 phone"><div class="face"><div class="scr"><div class="ph"><b>${esc(B().co)}</b></div><div class="ms" aria-live="polite"></div><div class="opt"></div><form data-a="own"><input name="m" maxlength="300" autocomplete="off" enterkeyhint="send" placeholder="${L("Write a message", "Escribe un mensaje")}" aria-label="${L("Message", "Mensaje")}"><button class="snd" aria-label="${L("Send", "Enviar")}">${I.send}</button></form></div></div></div></div><div class="tls">${TILES()
      .map(([k, n], i) => `<section class="tl" data-t="${k}"><h2><i>${i + 1}</i>${n}</h2><div></div></section>`)
      .join("")}<div class="aft"></div></div></div>`,
  start() {
    phone3d();
    if (S.sim?.l) return runTest();
    const b = B();
    $(".opt").innerHTML = b.samples.slice(0, 3).map((s, i) => `<button data-a="sample" data-k="${i}">${esc(t(s.m))}</button>`).join("");
    idleTiles();
    if (S.sim?.first) startTest(S.sim.first);
  },
  update() {},
};
const DAYS = [["Today", "Hoy"], ["Tue", "mar"], ["Wed", "mié"], ["Thu", "jue"], ["Fri", "vie"]];
const RING = '<div class="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34"/><circle cx="40" cy="40" r="34" class="g"/></svg><b>5 s</b></div>';
/* The ring fills while the assistant writes */
async function answering(ok) {
  const e = tile("reply", RING, true),
    b = $("b", e);
  e.classList.remove("run");
  void e.offsetWidth;
  e.classList.add("run");
  for (let i = 1; i <= 5; i++) {
    b.textContent = i + " s";
    await pause(210);
    if (!ok()) return false;
  }
  $("div", e).insertAdjacentHTML("beforeend", `<p class="big c">${L("Answered in 5 seconds", "Contestó en 5 segundos")}</p>`);
  return true;
}
const mini = (hot, cls = "") => {
  const b = B();
  return `<div class="mcal ${cls}">${TODAY.map((d, i) => `<div><small>${t(DAYS[i])}</small>${b.times.map((m) => { const k = `${i}-${m}`, h = hot.some((s) => s.join("-") === k); return `<u class="${h ? "h" : b.book[k] || (i === 0 && m <= b.clock + 30) ? "b" : ""}">${h ? t(clockT(m)) : ""}</u>`; }).join("")}</div>`).join("")}</div>`;
};
function idleTiles() {
  tile("save", `<div class="mlist">${live(B()).slice(0, 2).map((l) => `<p>${esc(l.name)}</p>`).join("")}</div>`);
  tile("read", '<div class="gh"><s></s><s></s><s></s></div>');
  tile("reply", RING).classList.remove("run");
  tile("end", mini([]));
}
const tile = (k, h, on_) => {
  const e = $(`[data-t=${k}]`);
  if (!e) return null;
  if (h != null) $("div", e).innerHTML = h;
  if (on_) {
    $$(".tl").forEach((x) => x.classList.remove("hot"));
    e.classList.add("on", "hot");
    if (small()) e.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }
  return e;
};
function markQ(x, qs) {
  let h = esc(x);
  for (const q of qs) {
    const e = esc(q),
      i = h.indexOf(e);
    if (i >= 0 && !h.slice(0, i).match(/<mark>[^<]*$/)) h = h.slice(0, i) + "<mark>" + e + "</mark>" + h.slice(i + e.length);
  }
  return h;
}
function startTest(o) {
  const b = B(),
    l0 = b.leads.find((l) => l.raw && norm(l.name) === norm(o.name) && norm(t(l.raw)) === norm(t(o.m)));
  if (l0) S.sim = { l: l0, o, dup: true };
  else {
    b.clock++;
    const l = newLead(b, o);
    l.raw = o.m;
    const p = decide(b, l, o.m);
    l.msgs.push({ f: "c", x: o.m });
    log(b, l, [`Wrote from ${[SRC[l.src]].flat()[0]}`, `Llegó por: ${[SRC[l.src]].flat().at(-1)}`]);
    apply(b, l, p);
    l.msgs.forEach((x) => (x.n = 0));
    S.sim = { l, p, o };
  }
  S.sel = S.sim.l.id;
  S.tab = S.sim.l.stage;
  badge();
  runTest();
}
const phoneMsgs = (list, typing) => {
  const m = $(".scr .ms");
  if (!m) return;
  m.innerHTML = list.map((x) => `<div class="bb ${x.f === "c" ? "mine" : ""}">${esc(t(x.x))}</div>`).join("") + (typing ? '<div class="ty cu"><i></i><i></i><i></i></div>' : "");
  m.scrollTop = m.scrollHeight;
};
async function runTest() {
  const m = S.sim,
    { l, p } = m,
    ok = () => S.sim === m && S.view === "test";
  $(".opt").innerHTML = "";
  $(".aft").innerHTML = "";
  $$(".tl").forEach((e) => e.classList.remove("on", "hot"));
  idleTiles();
  phoneMsgs([{ f: "c", x: m.o.m }]);
  await pause(650);
  if (!ok()) return;
  const others = live(B())
    .filter((x) => x !== l)
    .slice(0, 2);
  tile("save", `<div class="mlist"><p class="${m.dup ? "same" : "add"}">${esc(l.name)}<em>${m.dup ? L("Already here", "Ya estaba") : L("New", "Nuevo")}</em></p>${others.map((x) => `<p>${esc(x.name)}</p>`).join("")}</div>`, true);
  await pause(1100);
  if (!ok()) return;
  if (m.dup) {
    tile("read", `<p class="big">${L("The same message, sent twice, is saved once and answered once.", "El mismo mensaje, enviado dos veces, se guarda y se contesta una sola vez.")}</p>`, true);
    phoneMsgs(l.msgs);
    return after();
  }
  tile("read", `<p class="rd">${markQ(t(m.o.m), p.urgent.map((u) => u.q))}</p><span class="tag ${p.urgent.length ? "u" : ""}">${p.stop ? L("No more messages", "No más mensajes") : p.urgent.length ? L("Urgent", "Urgente") : L("Not urgent", "No es urgente")}</span>`, true);
  phoneMsgs([{ f: "c", x: m.o.m }], !!p.reply);
  await pause(1300);
  if (!ok()) return;
  if (p.reply) {
    if (!(await answering(ok))) return;
    phoneMsgs([{ f: "c", x: m.o.m }, { f: "a", x: p.reply }]);
    await pause(1100);
    if (!ok()) return;
  } else tile("reply", `<p class="big">${L("The first answer is off in your rules.", "En tus reglas apagaste la primera respuesta.")}</p>`, true);
  ending(m, p);
}
/* The last step: a time in the calendar, or a person */
function ending(m, p) {
  const { l } = m,
    you = (r) => `<div class="you"><i></i><b>${t(REASON[r])}</b><button class="btn pri" data-a="answer" data-id="${l.id}">${esc(L(`Answer ${fn(l)}`, `Contestar a ${fn(l)}`))}</button></div>`;
  if (p.stop) tile("end", `<p class="big">${L("It will not write again.", "No volverá a escribir.")}</p>`, true);
  else if (p.book) tile("end", mini([p.book], "done") + `<p class="big">${cap(t(slotL(p.book)))}</p>`, true);
  else if (p.offer) tile("end", mini(p.offer) + (p.pass ? you(p.pass) : ""), true);
  else if (p.pass) tile("end", you(p.pass), true);
  else tile("end", `<p class="big">${L("Answered. Nothing for you to do.", "Contestado. No tienes que hacer nada.")}</p>`, true);
  if (p.offer && !p.stop) {
    m.opts = [...p.offer.map((s) => both([(x) => cap(x), (x) => cap(x)], slotL(s))), ...(p.pass === "price" || p.price ? [] : [["How much will it cost?", "¿Cuánto va a costar?"]]), ["I want to talk to a person", "Quiero hablar con una persona"]];
    $(".opt").innerHTML = m.opts.map((o, i) => `<button data-a="reply" data-k="${i}">${esc(t(o))}</button>`).join("");
    const x = $(".scr .ms");
    x.scrollTop = x.scrollHeight;
    // On a phone the steps are below the chat: go back up to answer
    if (small()) pause(1900).then(() => S.sim === m && S.view === "test" && $(".st")?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" }));
  }
  after();
}
const want = () => (NO_CONTACT ? "" : `<p class="want">${L("Want this for your business?", "¿Quieres esto en tu negocio?")} ${contact("txt")}</p>`);
function after() {
  const m = S.sim;
  $(".aft").innerHTML = `<button class="btn" data-a="open" data-id="${m.l.id}">${L("Open the file", "Abrir la ficha")}</button>${m.l.slot ? `<button class="btn" data-a="go" data-k="cal">${L("See the calendar", "Ver la agenda")}</button>` : ""}${m.dup ? "" : `<button class="btn" data-a="twice">${L("Send it twice", "Enviarlo dos veces")}</button>`}<button class="btn" data-a="another">${L("Another message", "Otro mensaje")}</button>${want()}`;
}
async function testSay(txt) {
  const m = S.sim,
    { l } = m,
    b = B(),
    ok = () => S.sim === m && S.view === "test";
  if (m.busy) return;
  m.busy = 1;
  $(".opt").innerHTML = "";
  b.clock += 2;
  l.msgs.push({ f: "c", x: txt });
  if (l.stage === 0) l.stage = 1;
  const q = decide(b, l, txt),
    was = l.wait;
  const shown = l.msgs.slice();
  apply(b, l, q);
  if (!q.pass && was) l.wait = was;
  l.msgs.forEach((x) => (x.n = 0));
  S.tab = l.stage;
  phoneMsgs(shown, !!q.reply);
  const going = q.reply ? await answering(ok) : (await pause(600), ok());
  m.busy = 0;
  if (!going) return;
  phoneMsgs(l.msgs);
  await pause(700);
  if (!ok()) return;
  badge();
  ending(m, q.book && was ? { ...q, pass: null } : q);
}
let D3 = null,
  loading = false,
  put3 = null,
  mx = 0,
  my = 0,
  rot = [3, 12, 0];
async function phone3d() {
  put3 = null;
  if (small() || navigator.connection?.saveData) return;
  if (!D3 && !loading) {
    loading = true;
    try {
      D3 = await (await import("./devices.js")).start({ allowSlow: new URLSearchParams(location.search).has("3d") });
    } catch {
      D3 = null;
    }
    loading = false;
  }
  const el = $(".d3"),
    st = $(".st");
  if (!D3 || !el || put3) return;
  D3.view = parseFloat(getComputedStyle(st).perspective); // the page grows with a large monitor
  put3 = D3.add(el, st, { isPhone: true, tint: "#cdd6f5" });
  el.classList.add("gl");
  requestAnimationFrame(turn);
}
let last = 0;
function turn(now) {
  const el = $(".d3");
  if (!el || !put3) return;
  const dt = Math.min(50, now - last),
    k = still ? 1 : 1 - Math.exp(-dt / 240),
    f = still ? 0 : Math.sin(now / 1800),
    held = $(".st").matches(":hover") || $(".st").contains(document.activeElement);
  last = now;
  if (!held) {
    const to = [3 - my * 7 + f, 11 + mx * 16 + f, 0];
    rot = rot.map((v, i) => v + (to[i] - v) * k);
  }
  ["--x", "--y", "--z"].forEach((n, i) => el.style.setProperty(n, rot[i].toFixed(2) + "deg"));
  put3(rot, [0, 0]);
  requestAnimationFrame(turn);
}
addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  mx = e.clientX / innerWidth - 0.5;
  my = e.clientY / innerHeight - 0.5;
});

/* ---------- what you do ---------- */
const sample = (i) => {
  const b = B(),
    n = i ?? b.sn % b.samples.length,
    s = b.samples[n],
    r = Math.floor(b.sn / b.samples.length);
  b.sn++;
  return { name: s.name || s.n, need: s.need, src: s.src, m: s.m, ...(r ? { name: s.n.split(" ")[0] + " " + ["Hill", "Stone", "Lake", "Reed", "Fox"][(b.sn - 1) % 5] + (r > 2 ? " " + r : "") } : {}) };
};
const own = (m) => ({ name: L("Sam Taylor", "Sam Torres"), need: ["Test message", "Mensaje de prueba"], src: 1, m, mine: 1 });
const A = {
  go: (e) => go(e.dataset.k),
  lang: (e) => {
    S.lang = +e.dataset.k;
    S.tryT = null;
    if (S.view === "test") S.sim = null;
    try {
      localStorage.setItem("crm-lang", L("en", "es"));
    } catch {
      // Storage blocked: the language lasts until the page closes.
    }
    render();
  },
  pick: (e) => {
    const l = by(e.dataset.id);
    if (small() || S.view !== "today") return go("file", { sel: l.id });
    S.sel = l.id;
    S.role = l.auto ? "c" : "o";
    $(".cm input").value = "";
    on.change();
  },
  open: (e) => go("file", { sel: e.dataset.id }),
  answer: (e) => go("file", { sel: e.dataset.id }),
  tab: (e) => {
    S.tab = +e.dataset.k;
    VIEWS.board.update(true);
  },
  sug: (e) => {
    if (S.role !== "o") return void send(e.textContent);
    const i = $(".cm input");
    i.value = e.textContent;
    i.focus();
  },
  auto: () => {
    const l = by(S.sel);
    l.rt = (l.rt || 0) + 1;
    l.ctyp = false;
    l.auto = !l.auto;
    if (l.auto) l.wait = null;
    S.role = l.auto ? "c" : "o";
    log(B(), l, l.auto ? ["The assistant is answering again", "El asistente vuelve a contestar"] : ["You took over the chat", "Tomaste el chat"]);
    on.change();
  },
  stage: (e) => move(by(S.sel), +e.dataset.k),
  urg: () => {
    const l = by(S.sel),
      was = l.urgent.length;
    l.urgent = was ? [] : [{ l: ["You marked it as urgent", "Tú lo marcaste como urgente"] }];
    log(B(), l, was ? ["You marked it as not urgent", "Lo marcaste como no urgente"] : ["You marked it as urgent", "Lo marcaste como urgente"]);
    on.change();
  },
  block: (e) => {
    const k = e.dataset.k,
      b = B(),
      y = scrollY;
    if (b.book[k]) delete b.book[k];
    else b.book[k] = "x";
    render();
    scrollTo(0, y);
    $(`[data-k="${k}"]`)?.focus({ preventScroll: true });
  },
  can: (e) => {
    const k = e.dataset.k;
    B().rules.can[k] = !B().rules.can[k];
    ruled();
    $(`[data-a=can][data-k=${k}]`).focus({ preventScroll: true });
  },
  urx: (e) => {
    B().rules.urgent.splice(+e.dataset.k, 1);
    ruled();
  },
  pax: (e) => {
    B().rules.pass = B().rules.pass.filter((p) => p !== e.dataset.k);
    ruled();
  },
  paa: (e) => {
    B().rules.pass.push(e.dataset.k);
    ruled();
  },
  add: () => {
    S.add = 1;
    ruled();
    $(".ad input").focus();
  },
  trysend: () => {
    const x = $("#ti").value.trim();
    if (x) go("test", { sim: { first: own(x) } });
    else $("#ti").focus();
  },
  test: () => go("test", { sim: null }),
  another: () => go("test", { sim: null }),
  sample: (e) => startTest(sample(+e.dataset.k)),
  twice: () => startTest(S.sim.o),
  reply: (e) => testSay(S.sim.opts[+e.dataset.k]),
  lost: () => {
    S.lostOpen = !S.lostOpen;
    VIEWS.board.update();
  },
  win: (e) => move(by(e.dataset.id), 3),
  crm: (e) => {
    S.crm = +e.dataset.k;
    const y = scrollY;
    render();
    scrollTo(0, y);
    $(`[data-a=crm][data-k="${S.crm}"]`).focus({ preventScroll: true });
  },
  lose: () => {
    S.lose = !S.lose;
    on.change();
  },
  lwhy: (e) => {
    S.lose = 0;
    lose(by(S.sel), WHYLOST[+e.dataset.k]);
  },
  back: () => {
    const l = by(S.sel);
    l.lost = null;
    log(B(), l, ["You brought it back", "Lo recuperaste"]);
    on.change();
  },
};
document.addEventListener("click", (ev) => {
  const e = ev.target.closest("[data-a]");
  if (S.lose && !ev.target.closest(".mn")) {
    S.lose = 0;
    on.change();
  }
  if (e && !["FORM", "SELECT"].includes(e.tagName)) A[e.dataset.a]?.(e);
});
document.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = ev.target,
    a = f.dataset.a;
  if (a === "send") {
    const v = f.m.value;
    f.m.value = "";
    if (!send(v)) f.m.value = v;
  } else if (a === "addw") {
    const w = f.w.value.trim();
    if (w && !B().rules.urgent.some((u) => norm(t(u.l)) === norm(w))) B().rules.urgent.push({ l: w, word: w });
    S.add = null;
    ruled();
  } else if (a === "own") {
    const x = f.m.value.trim();
    if (!x || S.sim?.busy) return;
    f.m.value = "";
    if (S.sim?.l && !S.sim.dup && S.sim.opts) testSay(x);
    else startTest(own(x));
  }
});
document.addEventListener("change", (e) => {
  if (e.target.dataset.a !== "biz") return;
  Object.assign(S, { biz: e.target.value, sel: null, tryT: null, tab: 0, add: null, q: "", lostOpen: 0, sim: null, crm: S.crm });
  if (S.view === "file") S.view = "today";
  render();
});
document.addEventListener("input", (e) => {
  if (e.target.id === "q") {
    S.q = e.target.value.trim();
    if (S.q) {
      const i = B().stages.findIndex((_, i) => live(B()).some((l) => l.stage === i && hit(l)));
      if (i >= 0) S.tab = i;
    }
    VIEWS.board.update(true);
  } else if (e.target.id === "ti") {
    S.tryT = e.target.value;
    tryRules();
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".card")) {
    e.preventDefault();
    A.open(e.target);
  }
  if (e.key === "Escape" && (S.add || S.lose)) {
    if (S.add) {
      S.add = null;
      ruled();
    } else A.lose();
  }
});
/* A name next to the dot under the pointer */
document.addEventListener("pointerover", (e) => {
  const d = e.target.closest?.("[data-tip]"),
    T = $("#tip");
  if (!d) return void T.classList.remove("on");
  const r = d.getBoundingClientRect();
  T.textContent = d.dataset.tip;
  T.classList.add("on");
  T.style.left = Math.min(innerWidth - T.offsetWidth - 8, Math.max(8, r.x + r.width / 2 - T.offsetWidth / 2)) + "px";
  T.style.top = r.y - T.offsetHeight - 9 + "px";
});
let drag;
document.addEventListener("dragstart", (e) => {
  const c = e.target.closest?.(".card");
  if (!c) return;
  drag = c.dataset.id;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", drag);
  setTimeout(() => c.classList.add("dr"));
});
document.addEventListener("dragend", () => {
  drag = null;
  $$(".dr,.over").forEach((x) => x.classList.remove("dr", "over"));
});
document.addEventListener("dragover", (e) => {
  const c = drag && e.target.closest?.(".col");
  $$(".over").forEach((x) => x !== c && x.classList.remove("over"));
  if (c) {
    e.preventDefault();
    c.classList.add("over");
  }
});
document.addEventListener("drop", (e) => {
  const c = drag && e.target.closest?.(".col");
  if (!c) return;
  e.preventDefault();
  const l = by(drag);
  drag = null;
  c.classList.remove("over");
  if (!l) return;
  if (+c.dataset.st !== 4) move(l, +c.dataset.st);
  else if (!l.lost) lose(l, WHYLOST[3]);
});
let was = small();
addEventListener("resize", () => {
  if (was === small()) return;
  was = small();
  if (S.view !== "test" || !S.sim) render();
});
render();
