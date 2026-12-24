/* The demo app: screens, chat and the simulated customers. Nothing is saved or sent: it all lives in this page. */
import { BIZ, REASON, SRC, TODAY, canDefault, passDefault } from "./businesses.js";
import { CHAT, CRMS, GONE, WHYLOST } from "./conversations.js";
import { amount, both, cap, clockT, join, norm, plan, slotL } from "./assistant.js";
const $ = (s, e = document) => e.querySelector(s),
  $$ = (s, e = document) => [...e.querySelectorAll(s)];
const S = {
  biz: "roofing",
  lang: 0,
  view: "board",
  sel: null,
  role: "c",
  tab: 0,
  more: {},
  sim: null,
  add: null,
  tryT: null,
  nid: 0,
  fresh: null,
};
try {
  S.lang = localStorage.getItem("crm-lang") === "es" ? 1 : 0;
} catch {
  // Private windows can block storage: the page starts in English.
}
if (location.hash === "#es") S.lang = 1;
const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
const L = (a, b) => (S.lang ? b : a),
  t = (x) => (Array.isArray(x) ? x[S.lang] : (x ?? ""));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (n) => "$" + Math.round(n).toLocaleString("en-US"),
  B = () => BIZ[S.biz],
  by = (id) => B().leads.find((l) => l.id === id);
const fn = (l) => l.name.split(" ")[0],
  ini = (l) =>
    l.name
      .split(" ")
      .map((w) => w[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
const X_ = '<svg viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8"/></svg>',
  SEND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20.500 21.500 12 3 3.500v6.600L15 12 3 13.900z"/></svg>';

/* ---------- data ---------- */
for (const k in BIZ) {
  const b = BIZ[k];
  b.key = k;
  b.clock = 854;
  b.book = {};
  b.sn = 0;
  b.rules = { urgent: b.urgent.slice(), can: canDefault(), pass: passDefault() };
  b.leads = b.leads.map(([name, need, src, stage, o]) => {
    const l = {
      id: "l" + S.nid++,
      name,
      need,
      src,
      stage,
      urgent: [],
      msgs: [],
      hist: [],
      auto: !o.wait,
      wait: null,
      v: 0,
      ...o,
      seen: new Set(),
    };
    if (l.slot) b.book[l.slot.join("-")] = l.id;
    const C = b.chats[name],
      K = CHAT[name],
      hi = [`Hi ${fn(l)}, I'm the AI assistant at ${b.co}.`, `Hola ${fn(l)}, soy el asistente de IA de ${b.co}.`];
    if (C) l.msgs = C.map(([f, x]) => ({ f, x }));
    else {
      l.msgs = [
        { f: "c", x: K[0] },
        { f: "a", x: join(hi, K[1]), k: ["5 seconds later", "5 segundos después"] },
      ];
      if (K[2]) l.msgs.push({ f: "c", x: K[2] });
      if (l.slot) l.msgs.push({ f: "a", x: both(b.bookT, slotL(l.slot)) });
      else if (stage === 1)
        l.msgs.push({
          f: "a",
          x: [`Thank you. When you want, I can book a ${b.visit[0]} for you.`, `Gracias. Cuando quieras te agendo una ${b.visit[1]}.`],
        });
      if (l.v && b.quoteStage)
        l.msgs.push({
          f: "o",
          x: [
            `Hi ${fn(l)}, the price is ${usd(l.v)}. Do you want to go ahead?`,
            `Hola ${fn(l)}, el precio es ${usd(l.v)}. ¿Quieres seguir adelante?`,
          ],
        });
      if (K[3]) l.msgs.push({ f: "c", x: K[3] });
    }
    const w = l.when && l.when[0],
      n = parseInt(w),
      tm = w === "Just now" ? 853 : /min/.test(w || "") ? 854 - n : /h ago/.test(w || "") ? 854 - 60 * n : null,
      day = tm
        ? clockT(tm)
        : [
            ["Fri", "Vie"],
            ["Fri", "Vie"],
            ["Thu", "Jue"],
            ["Wed", "Mié"],
          ][stage],
      nx = tm ? day : ["Fri", "Vie"];
    l.hist = [
      { t: day, l: [`Wrote from ${[SRC[src]].flat()[0]}`, `Llegó por: ${[SRC[src]].flat().at(-1)}`] },
      {
        t: day,
        l: ["First answer sent", "Primera respuesta enviada"],
        s: ["AI assistant, in 5 seconds", "Asistente de IA, en 5 segundos"],
      },
    ];
    if (l.slot) {
      l.hist.push({
        t: day,
        l: both([(s) => `${cap(b.visit[0])} booked, ${s}`, (s) => `${cap(b.visit[1])} agendada, ${s}`], slotL(l.slot)),
      });
      if (l.slot[0] === 0)
        l.hist.push({ t: clockT(l.slot[1] + 50), l: [`${cap(b.visit[0])} done`, `${cap(b.visit[1])} hecha`], s: [b.who, b.who] });
    }
    if (l.v && b.quoteStage) l.hist.push({ t: nx, l: [`You sent a price: ${usd(l.v)}`, `Enviaste un precio: ${usd(l.v)}`] });
    if (stage === 3) l.hist.push({ t: nx, l: l.tag || b.stages[3] });
    if (l.wait) l.hist.push({ t: day, l: ["Passed to you", "Te lo pasó a ti"], s: REASON[l.wait] });
    return l;
  });
  for (const [name, need, src, stage, why] of GONE[k])
    b.leads.push({
      id: "l" + S.nid++,
      name,
      need,
      src,
      stage,
      urgent: [],
      msgs: [
        {
          f: "c",
          x: [
            `Hi, I have a question about this: ${need[0].toLowerCase()}.`,
            `Hola, tengo una consulta sobre esto: ${need[1].toLowerCase()}.`,
          ],
        },
      ],
      hist: [
        { t: ["Dec", "Dic"], l: [`Wrote from ${[SRC[src]].flat()[0]}`, `Llegó por: ${[SRC[src]].flat().at(-1)}`] },
        { t: ["Dec", "Dic"], l: ["Lost", "Perdido"], s: WHYLOST[why] },
      ],
      auto: false,
      wait: null,
      v: 0,
      lost: WHYLOST[why],
    });
}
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
  `<a class="pill ${style}" href="https://wa.me/${WHATSAPP}?text=${encodeURIComponent(L("Hi Johnny, I saw your CRM demo.", "Hola Johnny, vi tu demo del CRM."))}" target="_blank" rel="noopener">${L("Message me on WhatsApp", "Escríbeme por WhatsApp")}</a>`;
const CODE = "https://github.com/JohnnyRomo5454/AI-automation";
const live = (b) => b.leads.filter((l) => !l.lost),
  unit = (n) => t(B().w[n === 1 ? 0 : 1]);
const waiting = () => B().leads.filter((l) => l.wait && !l.lost);
const log = (b, l, x, s, fu) => l.hist.push({ t: clockT(b.clock), l: x, s, fu });
const setWait = (l, r) => {
  l.wait = r;
  l.when = ["Just now", "Ahora"];
  if (r) l.auto = false;
};
const tagOf = (l) =>
  l.lost
    ? l.lost
    : l.stop
      ? ["No more messages", "No enviar mensajes"]
      : l.urgent.length && l.stage < 2
        ? ["Urgent", "Urgente"]
        : l.tag ||
          (l.stage === 3
            ? B().stages[3]
            : l.slot
              ? [cap(B().visit[0]) + " booked", cap(B().visit[1]) + " agendada"]
              : l.owned
                ? ["You answered", "Contestaste tú"]
                : l.stage === 2
                  ? ["Sent", "Enviada"]
                  : ["Answered", "Contestado"]);
const valOf = (l) =>
  l.v
    ? usd(l.v)
    : l.slot && !l.tag
      ? both(
          [(d) => d, (d) => d],
          [
            `${["Today", "Tue", "Wed", "Thu", "Fri"][l.slot[0]]} ${clockT(l.slot[1])}`,
            `${["Hoy", "Mar", "Mié", "Jue", "Vie"][l.slot[0]]} ${clockT(l.slot[1])}`,
          ],
        )
      : l.when || "";
function newLead(b, o) {
  const l = {
    id: "l" + S.nid++,
    name: o.name,
    need: o.need,
    src: o.src ?? 1,
    stage: 0,
    urgent: [],
    msgs: [],
    hist: [],
    auto: true,
    wait: null,
    v: 0,
    when: ["Just now", "Ahora"],
    isNew: true,
    mine: o.mine,
  };
  b.leads.unshift(l);
  return l;
}
function bookSlot(b, l, sl) {
  if (l.slot) delete b.book[l.slot.join("-")];
  l.slot = sl;
  l.offer = null;
  b.book[sl.join("-")] = l.id;
  S.fresh = l.id;
  l.tag = null;
  if (l.stage < b.bookStage) l.stage = b.bookStage;
  l.hist = l.hist.filter((h) => !h.fu);
  log(b, l, both([(s) => `${cap(b.visit[0])} booked, ${s}`, (s) => `${cap(b.visit[1])} agendada, ${s}`], slotL(sl)), [
    `${fn(l)} picked the time`,
    `${fn(l)} eligió el horario`,
  ]);
  if (b.rules.can.remind)
    l.hist.push({ t: clockT(sl[1] - 60), l: ["Reminder", "Recordatorio"], s: ["Not sent yet", "Todavía no se envía"], fu: true });
}
/* Applies a plan to a lead. This is the only place where the assistant changes data. */
function apply(b, l, p) {
  const first = !l.msgs.some((m) => m.f !== "c");
  if (p.urgent.length) {
    const add = p.urgent.filter((u) => !l.urgent.some((x) => t(x.l) === t(u.l)));
    if (add.length && !l.urgent.length) log(b, l, ["Marked as urgent", "Marcado como urgente"], ["By your rules", "Por tus reglas"]);
    l.urgent.push(...add);
  }
  if (p.reply) {
    l.msgs.push({ f: "a", x: p.reply, k: first ? ["5 seconds later", "5 segundos después"] : null, n: 1 });
    if (first)
      log(b, l, ["First answer sent", "Primera respuesta enviada"], ["AI assistant, in 5 seconds", "Asistente de IA, en 5 segundos"]);
  }
  l.offer = p.offer;
  if (p.stop) {
    l.stop = true;
    l.auto = false;
    l.wait = null;
    l.offer = null;
    log(
      b,
      l,
      ["Asked for no more messages", "Pidió no recibir más mensajes"],
      ["The assistant will not write again", "El asistente no volverá a escribir"],
    );
  }
  if (p.book) bookSlot(b, l, p.book);
  if (p.pass) {
    setWait(l, p.pass);
    if (p.offer) l.auto = true;
    log(b, l, ["Passed to you", "Te lo pasó a ti"], REASON[p.pass]);
  }
}
function react(b, l, price) {
  const k = (l.rt = (l.rt || 0) + 1);
  if (l.mine || l.stop || l.lost || (l.thanked && !price)) return;
  const yes = price && b.quoteStage === 2 && !l.agreed;
  setTimeout(
    () => {
      if (l.rt !== k || l.lost) return;
      l.ctyp = true;
      upd();
    },
    still ? 20 : 900,
  );
  setTimeout(
    () => {
      if (l.rt !== k || l.lost) return;
      l.ctyp = false;
      b.clock += 2;
      l.msgs.push({
        f: "c",
        x: yes ? ["That works for me. Let's do it!", "Me parece bien. ¡Adelante!"] : ["Perfect, thank you!", "Perfecto, ¡gracias!"],
        n: 1,
      });
      if (yes) {
        l.agreed = true;
        setWait(l, "yes");
        log(b, l, ["Said yes to the price", "Aceptó el precio"]);
        if (S.sel === l.id) S.role = "o";
      } else l.thanked = true;
      upd();
    },
    still ? 60 : 2900,
  );
}
function lose(l, w) {
  const b = B();
  l.lost = w;
  l.rt = (l.rt || 0) + 1;
  l.ctyp = false;
  l.wait = null;
  l.auto = false;
  l.offer = null;
  if (l.slot && l.stage < 3 && l.slot[0] > 0) {
    delete b.book[l.slot.join("-")];
    l.slot = null;
  }
  l.hist = l.hist.filter((h) => !h.fu);
  log(b, l, ["Lost", "Perdido"], w);
  toast([`${l.name} is now in Lost. The report is up to date.`, `${l.name} pasó a Perdidos. El reporte ya se actualizó.`]);
  upd();
}
function customerSays(b, l, text, done) {
  l.rt = (l.rt || 0) + 1;
  l.ctyp = false;
  l.msgs.push({ f: "c", x: text, n: 1 });
  b.clock++;
  if (l.stage === 0 && l.msgs.length > 1) l.stage = 1;
  l.isNew = false;
  if (!l.auto) {
    if (!l.stop && !l.wait) {
      setWait(l, "wrote");
      log(b, l, ["Wrote back to you", "Te volvió a escribir"]);
    } else if (l.stop && !l.wait) setWait(l, "wrote");
    upd();
    done?.();
    return;
  }
  l.typing = true;
  upd();
  setTimeout(
    () => {
      l.typing = false;
      if (l.auto) apply(b, l, plan(b, l, text, b.clock));
      upd();
      done?.();
    },
    still ? 50 : 1100,
  );
}
function ownerSays(b, l, text) {
  b.clock++;
  l.msgs.push({ f: "o", x: text, n: 1 });
  l.auto = false;
  l.wait = null;
  l.owned = true;
  l.tag = null;
  l.when = ["Just now", "Ahora"];
  if (l.stage === 0) l.stage = 1;
  const a = amount(text);
  if (a && b.quoteStage === 2 && l.stage < 3) {
    l.v = a.n;
    if (l.stage < 2) l.stage = 2;
    log(b, l, [`You sent a price: ${usd(a.n)}`, `Enviaste un precio: ${usd(a.n)}`]);
    toast([`Price sent. ${fn(l)} is now in Quoted.`, `Precio enviado. ${fn(l)} pasó a Cotizado.`]);
  } else log(b, l, ["You answered", "Contestaste tú"]);
  S.role = "c";
  react(b, l, !!a);
  upd();
}
function move(l, st) {
  if (l.stage === st && !l.lost) return;
  const b = B(),
    from = l.stage;
  l.lost = null;
  l.stage = st;
  if (st === 3) {
    l.wait = null;
    l.offer = null;
  }
  l.tag = null;
  log(b, l, [`You moved it to ${b.stages[st][0]}`, `Lo moviste a ${b.stages[st][1]}`]);
  S.tab = st;
  upd();
  ball(from, st);
  if (st === 3)
    toast([`${l.name}: ${b.stages[3][0]}. The report is up to date.`, `${l.name}: ${b.stages[3][1]}. El reporte ya se actualizó.`]);
}

/* ---------- shell ---------- */
let tt;
function toast(x) {
  const e = $("#toast");
  e.textContent = t(x);
  e.classList.add("on");
  clearTimeout(tt);
  tt = setTimeout(() => e.classList.remove("on"), 3600);
}
const NAV = [
  ["board", ["Leads", "Clientes"]],
  ["cal", ["Calendar", "Agenda"]],
  ["rep", ["Report", "Reporte"]],
  ["rules", ["Rules", "Reglas"]],
  ["conn", ["Your CRM", "Tu CRM"]],
];
const segB = () =>
  `<div class="seg bz" role="group" aria-label="${L("Type of business", "Tipo de negocio")}">${Object.entries(BIZ)
    .map(([k, b]) => `<button data-a="biz" data-k="${k}" aria-pressed="${k === S.biz}">${t(b.tab)}</button>`)
    .join("")}</div>`;
const segL = () =>
  `<div class="seg lg" role="group" aria-label="${L("Language", "Idioma")}"><button data-a="lang" data-k="0" aria-pressed="${!S.lang}">EN</button><button data-a="lang" data-k="1" aria-pressed="${!!S.lang}">ES</button></div>`;
/* What belongs to the demo and not to the product: which business to show, and the language. */
const strip = () =>
  `<div class="demo"><span class="note">${L("Demo with sample data and a simulated AI", "Demo con datos inventados y una IA simulada")}</span>${segB()}${segL()}</div>`;
const nav = () =>
  `${strip()}<header class="nav"><span class="d co">${B().co}</span><nav aria-label="${L("Main", "Principal")}">${NAV.map(([k, n]) => `<button data-a="go" data-k="${k}" ${k === S.view || (k === "board" && S.view === "file") ? 'aria-current="page"' : ""}>${k === "board" ? t(B().w[2]) : t(n)}</button>`).join("")}</nav></header>`;
function go(v, o = {}) {
  if (S.view === "sim" && v !== "sim") S.sim = null;
  S.view = v;
  Object.assign(S, o);
  render();
  scrollTo(0, 0);
}
const foot = () =>
  `<footer class="ft"><span>${L("Demo with sample data and a simulated AI.", "Demo con datos inventados y una IA simulada.")}</span><a href="${L("modules/", "modules/es/")}">${L("See the 15 automations", "Ver las 15 automatizaciones")}</a><a href="${CODE}">${L("Source code", "Código")}</a></footer>`;
function render() {
  document.documentElement.lang = L("en", "es");
  const a = $("#app");
  document.body.dataset.b = S.biz;
  document.body.style.background = S.view === "sim" ? "var(--n)" : "";
  a.innerHTML = { board: vBoard, file: vFile, cal: vCal, rep: vRep, rules: vRules, conn: vConn, sim: vSim }[S.view]();
  if (S.view !== "sim") a.insertAdjacentHTML("beforeend", foot());
  ({
    board: () => {
      upd(true);
      sizeBg();
    },
    file: () => upd(true),
    rules: tryRules,
    sim: simStart,
    rep: count,
  })[S.view]?.();
}
function upd(first) {
  if (S.view === "board") updBoard(first);
  else if (S.view === "file") updFile(first);
}

/* ---------- board ---------- */
function vBoard() {
  const b = B();
  if (!by(S.sel)) S.sel = (waiting()[0] || b.leads[0]).id;
  S.role = by(S.sel).wait ? "o" : "c";
  return `<div class="blue v">${nav()}<div id="bg"></div><main><section class="now"><div class="left"><h1></h1><p class="in"></p><div class="wq"></div><div class="act"><button class="pill po" data-a="test">${L("Send a test message", "Enviar un mensaje de prueba")}</button><button class="lnk" data-a="tour">${L("Take the 30-second tour", "Ver el recorrido de 30 segundos")}</button></div></div>
 <div class="phw"><div class="ph">${chatHTML(false)}</div></div></section>
 <section class="rest"><div class="rh"><div><h2 class="d">${L("Everyone else", "Los demás")}</h2><p>${L("Nothing for you to do here. Open one to read the chat.", "Aquí no tienes nada que hacer. Abre uno para leer el chat.")}</p></div><input class="fi" type="search" id="q" autocomplete="off" aria-label="${L("Search", "Buscar")}" placeholder="${L("Search by name", "Buscar por nombre")}" value="${esc(S.q || "")}"></div><div class="cols"><div class="ch"></div><div class="ch"></div><div class="ch"></div><div class="ch"></div><div class="tb"><i class="ball" style="left:${posOf(S.tab)}"></i></div>
 <div class="tabs" style="grid-column:1/-1"></div>${b.stages.map((s, i) => `<section class="co4" data-st="${i}" aria-label="${t(s)}"></section>`).join("")}</div>
 <div class="lo co5" data-st="4"></div></section></main></div>`;
}
const hit = (l) => !S.q || norm([l.name, l.need].flat().join(" ")).includes(norm(S.q));
/* The ones that need a person: a short list above, never mixed with the rest. */
const waitHTML = (l) =>
  `<div class="card w ${l.id === S.sel ? "sel" : ""}" data-id="${l.id}" data-a="card" role="button" tabindex="0"><b>${esc(l.name)}</b><p>${esc(t(REASON[l.wait]))}</p><time>${t(l.when)}</time><button class="ans" data-a="answer" data-id="${l.id}">${L("Answer", "Contestar")}</button></div>`;
const cardHTML = (l) =>
  `<div class="card ${l.lost ? "x" : ""}" data-id="${l.id}" data-a="card" role="button" tabindex="0" draggable="true"><b>${esc(l.name)}</b><p>${esc(t(l.need))}</p><div class="r"><span class="tag ${l.stage === 3 && !l.lost ? "ok" : ""} ${l.urgent.length && l.stage < 2 && !l.stop && !l.lost ? "u" : ""}">${t(tagOf(l))}</span><span style="font-weight:700">${l.lost ? "" : t(valOf(l))}</span></div></div>`;
function updBoard(first) {
  const b = B(),
    old = {};
  $$(".card").forEach((c) => (old[c.dataset.id] = c.getBoundingClientRect()));
  const w = waiting().length;
  $(".wq").innerHTML = waiting().map(waitHTML).join("");
  $(".in").textContent = w
    ? L("The AI assistant answers everyone else.", "A los demás los atiende el asistente de IA.")
    : L("The AI assistant is taking care of everyone.", "El asistente de IA está atendiendo a todos.");
  $(".left h1").textContent = w
    ? w === 1
      ? L(`1 ${unit(1)} is waiting for you`, `1 ${unit(1)} te está esperando`)
      : L(`${w} ${unit(w)} are waiting for you`, `${w} ${unit(w)} te están esperando`)
    : L("Nobody is waiting for you", "Nadie te está esperando");
  const chs = $$(".ch"),
    cos = $$(".co4"),
    rest = live(b).filter((l) => !l.wait && hit(l));
  b.stages.forEach((s, i) => {
    const ls = rest.filter((l) => l.stage === i),
      sum = ls.reduce((a, l) => a + l.v, 0),
      n = ls.length;
    chs[i].innerHTML =
      `<h3>${t(s)}</h3><small>${n} ${i === 3 ? L("this month", "este mes") : unit(n)}${sum ? ", " + usd(sum) : ""}</small>`;
    const max = S.more[S.biz + i] || S.q ? 99 : 3,
      show = ls.slice(0, max);
    if (ls.length - show.length === 1) show.push(ls.at(-1));
    cos[i].innerHTML =
      show.map(cardHTML).join("") +
      (n > show.length ? `<button class="mr" data-a="more" data-k="${i}">${n - show.length} ${L("more", "más")}</button>` : "") +
      (n ? "" : `<p class="nil">${S.q ? L("No matches", "Sin resultados") : L("Drop a card here", "Suelta una tarjeta aquí")}</p>`);
    cos[i].classList.toggle("cur", S.tab === i);
  });
  const lo = b.leads.filter((l) => l.lost && hit(l)),
    op = S.lostOpen || (S.q && lo.length);
  $(".lo").innerHTML =
    `<button class="lob" data-a="lost" aria-expanded="${!!op}"><span class="d">${L("Lost", "Perdidos")}</span> ${lo.length}<em>${op ? L("Hide", "Ocultar") : L("Show", "Mostrar")}</em></button>` +
    (op ? `<div class="lg4">${lo.map(cardHTML).join("")}</div>` : "");
  $(".tabs").innerHTML = b.stages
    .map(
      (s, i) =>
        `<button data-a="tab" data-k="${i}" aria-pressed="${S.tab === i}">${t(s)} ${rest.filter((l) => l.stage === i).length}</button>`,
    )
    .join("");
  const bl = $(".tb .ball");
  if (!bl.dataset.mv) bl.style.left = posOf(S.tab);
  if (!first && !still)
    $$(".card").forEach((c) => {
      const o = old[c.dataset.id],
        r = c.getBoundingClientRect();
      if (!r.width) return;
      if (o && o.width) {
        const dx = o.left - r.left,
          dy = o.top - r.top;
        if (Math.abs(dx) + Math.abs(dy) > 2) {
          c.style.zIndex = Math.abs(dx) > 40 ? 5 : 1;
          c.animate(
            Math.abs(dx) > 40
              ? [
                  { transform: `translate(${dx}px,${dy}px)` },
                  { transform: `translate(${dx / 2}px,${dy / 2 - 46}px) rotate(5deg)` },
                  { transform: "none" },
                ]
              : [{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }],
            { duration: Math.abs(dx) > 40 ? 800 : 450, easing: "cubic-bezier(.3,.7,.2,1)" },
          );
        }
      } else
        c.animate(
          [
            { opacity: 0, transform: "translateY(-24px) scale(.94)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 450, easing: "ease-out" },
        );
    });
  fillChat();
  sizeBg();
}
const posOf = (i) => (innerWidth <= 860 ? `${8 + i * 28}%` : `calc(${i} * (100% + 20px) / 4 + 90px)`);
function ball(a, z) {
  const e = $(".tb .ball");
  if (!e || still) return;
  e.dataset.mv = 1;
  e.style.display = "block";
  e.animate([{ left: posOf(a) }, { left: posOf(z) }], { duration: 900, easing: "cubic-bezier(.4,0,.1,1)", fill: "forwards" }).onfinish =
    () =>
      setTimeout(() => {
        if (e.isConnected) {
          e.style.left = posOf(z);
          e.style.display = "";
          delete e.dataset.mv;
        }
      }, 350);
}
function sizeBg() {
  const g = $("#bg");
  if (g) g.style.height = $(".now").getBoundingClientRect().bottom + scrollY + "px";
}

/* ---------- chat ---------- */
const chatHTML = (f) =>
  `<div class="chat">${f ? `<button class="au" data-a="auto" role="switch"><span class="tg"></span><span></span><em></em></button>` : `<div class="hd"></div>`}<div class="ms" tabindex="0" aria-label="${L("Messages", "Mensajes")}"></div><div class="sg"></div><div class="cm"><div class="seg" role="group" aria-label="${L("Who writes", "Quién escribe")}"><button data-a="role" data-k="c"></button><button data-a="role" data-k="o"></button></div><form data-a="send"><input name="m" maxlength="300" autocomplete="off"><button class="snd" aria-label="${L("Send", "Enviar")}">${SEND}</button></form></div></div>`;
function sugs(l) {
  const b = B();
  if (S.role === "o") {
    const n = fn(l);
    if (l.stop) return [];
    if (l.wait === "price" || (l.wait === "unsure" && b.quoteStage)) return [b.ownerPrice.map((x) => x.replace("{n}", n))];
    if (l.wait === "medical")
      return [[`Hi ${n}, the doctor will call you in 10 minutes.`, `Hola ${n}, la doctora te llamará en 10 minutos.`]];
    if (l.wait === "yes") return [[`Great ${n}! I will send you the invoice today.`, `¡Genial, ${n}! Hoy te envío la factura.`]];
    if (l.wait === "closed")
      return [[`Hi ${n}, we can open Saturday at 10:00 for you.`, `Hola ${n}, podemos abrir el sábado a las 10:00 para ti.`]];
    return [
      [`Hi ${n}, I will call you in 10 minutes.`, `Hola ${n}, te llamo en 10 minutos.`],
      ...(l.stage < 2 && !l.v ? [b.ownerPrice.map((x) => x.replace("{n}", n))] : []),
    ];
  }
  if (l.stop) return [];
  if (l.stage === 3)
    return [
      ["When do you start?", "¿Cuándo empiezan?"],
      ["I want to talk to a person", "Quiero hablar con una persona"],
    ];
  const o = l.offer
    ? l.offer.map((s) => both([(x) => cap(x) + " please", (x) => cap(x) + " por favor"], slotL(s)))
    : l.v && l.stage === 2
      ? [["Yes, let's do it", "Sí, adelante"]]
      : [];
  return [
    ...o,
    ...(l.slot && l.stage < 3 && l.slot[0] > 0
      ? [[`Can I move my ${b.visit[0]} to Thursday?`, `¿Puedo mover mi ${b.visit[1]} al jueves?`]]
      : l.offer || l.v
        ? []
        : [["Can we do it tomorrow?", "¿Puede ser mañana?"]]),
    l.v ? ["Can you give me a lower price?", "¿Me das un mejor precio?"] : ["How much will it cost?", "¿Cuánto va a costar?"],
    ["I want to talk to a person", "Quiero hablar con una persona"],
    ["Please don't text me again", "Ya no me manden mensajes"],
  ];
}
function fillChat() {
  const l = by(S.sel),
    c = $(".chat");
  if (!l || !c) return;
  const f = !!$(".file .chat");
  // Next to the list there is no choice of who writes: you, or the customer while the assistant answers.
  if (!f) S.role = l.auto ? "c" : "o";
  if (f) {
    const a = $(".au", c);
    a.setAttribute("aria-checked", l.auto);
    a.setAttribute("aria-disabled", !!l.stop);
    a.lastChild.textContent = l.stop || l.lost ? "" : l.auto ? L("Take over", "Contestar yo") : L("Hand back", "Que siga el asistente");
    a.children[1].textContent = l.lost
      ? L("Closed as lost", "Cerrado como perdido")
      : l.stop
        ? L("Asked for no more messages", "Pidió no recibir más mensajes")
        : l.auto
          ? L("The assistant is answering", "El asistente está contestando")
          : L("You are answering", "Estás contestando tú");
  } else
    $(".hd", c).innerHTML =
      `<span class="d av">${esc(ini(l))}</span><span>${esc(l.name)}<small>${l.auto ? L("The assistant is answering", "El asistente contesta") : L("You are answering", "Contestas tú")}</small></span><button class="op" data-a="open" data-id="${l.id}">${L("Open", "Abrir")}</button>`;
  const m = $(".ms", c),
    end = m.dataset.id !== l.id || m.scrollHeight - m.scrollTop - m.clientHeight < 140;
  m.dataset.id = l.id;
  m.innerHTML =
    l.msgs
      .map((x) => {
        const n = x.n;
        x.n = 0;
        return `<div class="bb ${x.f === "c" ? "" : x.f === "a" ? "me" : "ow"} ${n ? "nw" : ""}">${x.f === "a" ? `<small>${L("AI assistant", "Asistente de IA")}${x.k ? ", " + t(x.k) : ""}</small>` : x.f === "o" ? `<small>${L("You", "Tú")}</small>` : ""}${esc(t(x.x))}</div>`;
      })
      .join("") +
    (l.ctyp ? '<div class="ty cu"><i></i><i></i><i></i></div>' : "") +
    (l.typing ? '<div class="ty"><i></i><i></i><i></i></div>' : "") +
    (l.wait
      ? `<div class="fy">${t(REASON[l.wait])}. <b>${esc(L(`${fn(l)} is waiting for you.`, `${fn(l)} te está esperando.`))}</b>${l.wait === "yes" ? `<button class="ans" data-a="win" data-id="${l.id}">${L("Mark as won", "Marcar como ganado")}</button>` : ""}</div>`
      : "") +
    (l.stop ? `<div class="sy">${L("The assistant will not write again.", "El asistente no volverá a escribir.")}</div>` : "");
  $(".sg", c).innerHTML = (l.lost ? [] : sugs(l))
    .slice(0, f ? 4 : 3)
    .map((s) => `<button data-a="sug">${esc(t(s))}</button>`)
    .join("");
  const rs = $$(".cm .seg button", c);
  rs[0].textContent = L("As the customer", "Como cliente");
  rs[1].textContent = L("As you", "Como tú");
  rs.forEach((r) => r.setAttribute("aria-pressed", r.dataset.k === S.role));
  const i = $(".cm input", c);
  i.placeholder = S.role === "c" ? L(`Write as ${fn(l)}`, `Escribe como ${fn(l)}`) : L(`Answer ${fn(l)}`, `Contesta a ${fn(l)}`);
  i.setAttribute("aria-label", i.placeholder);
  i.disabled = !!l.lost || (!!l.stop && S.role === "o");
  if (end) m.scrollTop = m.scrollHeight;
}
function send(text) {
  const l = by(S.sel),
    x = text.trim();
  if (!l || !x || l.typing || l.lost) return false;
  const st = l.stage;
  const af = () => {
    if (l.stage !== st && S.view === "board") {
      S.tab = l.stage;
      ball(st, l.stage);
    }
  };
  if (S.role === "o") {
    if (l.stop) {
      toast(["This customer asked for no more messages.", "Este cliente pidió no recibir más mensajes."]);
      return false;
    }
    ownerSays(B(), l, x);
    af();
  } else customerSays(B(), l, x, af);
  return true;
}

/* ---------- file ---------- */
function vFile() {
  const l = by(S.sel);
  S.lose = 0;
  S.role = l.wait ? "o" : "c";
  return `<div class="v"><div class="blue"><div id="bg" style="height:0"></div>${nav()}</div><main class="fl"><h1>${esc(l.name)}</h1><div class="fx"></div><div class="sts" role="group" aria-label="${L("Stage", "Etapa")}"><span class="fill"></span>${B()
    .stages.map((s, i) => `<button data-a="stage" data-k="${i}">${t(s)}</button>`)
    .join(
      "",
    )}<span class="bl"></span></div><div class="f3"><section class="why"></section><section class="hs"></section><section class="file">${chatHTML(true)}</section></div></main></div>`;
}
function updFile() {
  const l = by(S.sel),
    b = B();
  $(".fx").innerHTML =
    (l.urgent.length && !l.stop && !l.lost ? `<span class="tag u">${L("Urgent", "Urgente")}</span>` : "") +
    `<span>${esc(t(l.need))}</span><span>555-01${String(10 + ((+l.id.slice(1) * 7) % 89)).padStart(2, "0")}</span>` +
    (l.slot ? `<span>${cap(t(b.visit))} ${t(slotL(l.slot))} ${L("with", "con")} ${b.who}</span>` : "") +
    (l.lost ? `<span class="tag">${L("Lost", "Perdido")}</span>` : "") +
    (l.v ? `<span>${usd(l.v)}</span>` : "");
  $$(".sts button").forEach((e, i) => {
    e.classList.toggle("dn", i <= l.stage);
    if (i === l.stage) e.setAttribute("aria-current", "step");
    else e.removeAttribute("aria-current");
  });
  const px = innerWidth <= 860 ? `${(l.stage + 1) * 25 - 4}%` : `${(l.stage + 1) * 25 - 7}%`;
  $(".sts .fill").style.width = px;
  $(".sts .bl").style.left = px;
  $(".why").innerHTML = l.lost
    ? `<h2>${L("Why it was lost", "Por qué se perdió")}</h2><div class="q"><p>${t(l.lost)}</p></div><div class="bt"><button data-a="back">${L("Bring it back", "Recuperarlo")}</button></div>`
    : (l.wait
        ? `<h2>${L("Why it is waiting for you", "Por qué te toca a ti")}</h2><div class="fy"><span class="d">${t(REASON[l.wait])}</span>${whyT(l)}</div>`
        : "") +
      (l.urgent.length
        ? `<h2 ${l.wait ? 'style="margin-top:28px;font-size:29px"' : ""}>${L("Why it is urgent", "Por qué es urgente")}</h2>${l.urgent.map((u) => `<div class="q">${u.q ? `<mark>"${esc(u.q)}"</mark>` : ""}<p>${u.q ? `${esc(t(u.l))}: ${L("it is on your urgent list", "está en tu lista de urgentes")}` : t(u.l)}</p></div>`).join("")}`
        : l.wait
          ? ""
          : `<h2>${L("Not urgent", "No es urgente")}</h2><div class="q"><p>${L("Nothing in the messages matches your urgent list.", "En los mensajes no hay nada de tu lista de urgentes.")}</p></div>`) +
      `<div class="bt"><button data-a="urg">${l.urgent.length ? L("It is not urgent", "No es urgente") : L("Mark as urgent", "Marcar como urgente")}</button><button data-a="go" data-k="rules">${L("Change the rules", "Cambiar las reglas")}</button>${l.stage < 3 ? `<button data-a="lose" aria-expanded="${!!S.lose}">${L("Mark as lost", "Marcar como perdido")}</button>` : ""}${S.lose && l.stage < 3 ? `<div class="wl"><p>${L("Why?", "¿Por qué?")}</p>${WHYLOST.map((w, i) => `<button data-a="lwhy" data-k="${i}">${t(w)}</button>`).join("")}</div>` : ""}</div>`;
  $(".hs").innerHTML =
    `<h2>${L("What has happened", "Qué pasó")}</h2><ol>${l.hist.map((h, i) => `<li class="${h.fu ? "fu" : ""} ${l.hist[i + 1]?.fu ? "bf" : ""}"><span>${i && Array.isArray(h.t) && t(l.hist[i - 1].t) === t(h.t) ? "" : t(h.t)}</span><i></i><div>${esc(t(h.l))}${h.s ? `<small>${esc(t(h.s))}</small>` : ""}</div></li>`).join("")}</ol>`;
  fillChat();
  $("#bg").style.height = $(".sts").getBoundingClientRect().bottom + scrollY + 18 + "px";
}
const whyT = (l) =>
  ({
    price: L("Your rules say that only you give prices.", "Tus reglas dicen que solo tú das precios."),
    medical: L("The assistant never gives medical advice.", "El asistente nunca da consejos médicos."),
    person: L("Any customer can ask for a person at any time.", "Cualquier cliente puede pedir hablar con una persona."),
    nofirst: L("The first answer is off in your rules.", "En tus reglas apagaste la primera respuesta."),
    nobook: L("Booking is off in your rules.", "En tus reglas apagaste las citas."),
    yes: L("Write the next step and move the lead to Won.", "Dile cuál es el siguiente paso y muévelo a Ganado."),
    wrote: L("You are answering this chat, not the assistant.", "Este chat lo contestas tú, no el asistente."),
  })[l.wait] || L("The assistant did not guess. It asked for you.", "El asistente no quiso adivinar y te lo pasó a ti.");

/* ---------- calendar ---------- */
function vCal() {
  const b = B(),
    n = b.leads.filter((l) => l.slot).length;
  let h = `<span class="hd5"></span>${TODAY.map((d, i) => `<h3 class="hd5 ${i ? "" : "td"}">${t(d)}</h3>`).join("")}`;
  const mob = innerWidth <= 860;
  const cell = (d, m) => {
    const k = b.book[d + "-" + m],
      l = k && k !== "x" && by(k);
    if (l) {
      const f = S.fresh === l.id;
      return `<button class="sl bk ${f ? "nw" : ""}" data-a="open" data-id="${l.id}">${esc(l.name)}<small>${esc(t(l.need))}</small></button>`;
    }
    if (d === 0 && m <= b.clock + 30) return `<div class="sl pa">${L("Past", "Ya pasó")}</div>`;
    return `<button class="sl ${k ? "bl" : "fr"}" data-a="block" data-k="${d}-${m}" aria-pressed="${!!k}">${k ? L("Blocked", "Bloqueado") : L("Free", "Libre")}</button>`;
  };
  if (mob)
    h = TODAY.map(
      (d, i) =>
        `<h3 class="${i ? "" : "td"}">${t(d)}</h3>` + b.times.map((m) => `<span class="hr">${clockT(m)}</span>${cell(i, m)}`).join(""),
    ).join("");
  else h += b.times.map((m) => `<span class="hr">${clockT(m)}</span>` + TODAY.map((_, d) => cell(d, m)).join("")).join("");
  setTimeout(() => {
    S.fresh = null;
  }, 900);
  return `<div class="v">${nav()}<main class="pg"><h1>${b.key === "agency" ? L(`${n} calls this week`, `${n} llamadas esta semana`) : b.key === "clinic" ? L(`${n} appointments this week`, `${n} citas esta semana`) : L(`${n} visits this week`, `${n} visitas esta semana`)}</h1><p class="ld">${L("The assistant only offers the free times. Tap one to block it.", "El asistente solo ofrece los horarios libres. Toca uno para bloquearlo.")}</p><div class="wk">${h}</div></main></div>`;
}

/* ---------- report ---------- */
function vRep() {
  const b = B(),
    at = (i) => b.leads.filter((l) => l.stage >= i).length,
    N = [0, 1, 2, 3].map(at),
    w = live(b).filter((l) => l.stage === 3),
    sum = w.reduce((a, l) => a + l.v, 0);
  const src = SRC.map((s, i) => [s, b.leads.filter((l) => l.src === i).length]).sort((x, y) => y[1] - x[1]),
    lo = b.leads.filter((l) => l.lost),
    ws = WHYLOST.map((x) => [x, lo.filter((l) => t(l.lost) === t(x)).length])
      .filter((x) => x[1])
      .sort((x, y) => y[1] - x[1]),
    bars = (q) =>
      q
        .map(
          ([s, v], i) =>
            `<div class="br"><span>${t(s)}</span><span><i style="width:${(v / q[0][1]) * 82}%;${i ? "" : "background:var(--b);"}animation-delay:${0.5 + i * 0.12}s"></i><b class="d">${v}</b></span></div>`,
        )
        .join(""),
    mob = innerWidth <= 860,
    W = mob ? 390 : 1440,
    H = mob ? 190 : 236,
    cw = W / 4,
    cy = H / 2,
    k = (H - 16) / Math.max(N[0], 1);
  let T = "",
    Bt = "",
    tx = "";
  N.forEach((v, i) => {
    const h = Math.max((v * k) / 2, 5),
      x = i * cw,
      m = i < 3 ? Math.max((N[i + 1] * k) / 2, 5) : h;
    T += (i ? "" : `M0 ${cy - h}`) + `H${x + cw * 0.62}C${x + cw * 0.85} ${cy - h} ${x + cw * 0.8} ${cy - m} ${x + cw} ${cy - m}`;
    Bt = `C${x + cw * 0.8} ${cy + m} ${x + cw * 0.85} ${cy + h} ${x + cw * 0.62} ${cy + h}H${x}` + Bt;
    const big = h * 2 > (mob ? 44 : 62),
      fs = mob ? 32 : 52;
    tx += `<text x="${x + (mob ? 14 : 44)}" y="${big ? cy + fs * 0.34 : cy - h - 12}" style="fill:${big ? "#fff" : "var(--i)"}" font-family="Bric" font-weight="800" font-size="${fs}" data-n="${v}">${v}</text>`;
  });
  const h3 = Math.max((N[3] * k) / 2, 5),
    wt = waiting();
  return `<div class="v">${nav()}<main class="pg"><h1 class="won">${esc(t(b.won(w.length, usd(sum))))}</h1><p class="ld">${N[0] >= b.prev ? L(`New leads went from ${b.prev} to ${N[0]}. ${t(src[0][0])} brought the most.`, `Los clientes nuevos pasaron de ${b.prev} a ${N[0]}. La mayoría llegó por ${t(src[0][0])}.`) : ""}</p>
 <div class="fun"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${b.stages.map((s, i) => t(s) + " " + N[i]).join(", ")}"><path class="rv" d="${T}V${cy + h3}${Bt}Z" style="fill:var(--b)"/>${tx}</svg></div>
 <div class="fl4">${b.stages.map((s, i) => `<div>${t(s)}<small>${i ? `${Math.round((N[i] / Math.max(N[i - 1], 1)) * 100)}% ${L("moved on", "avanzó")}` : L("Last 30 days", "Últimos 30 días")}</small></div>`).join("")}</div>
 <div class="rp"><section><h2>${L("Where they came from", "De dónde llegaron")}</h2>${bars(src)}${lo.length ? `<h2 style="margin-top:38px">${L(`Why you lost ${lo.length}`, `Por qué perdiste ${lo.length}`)}</h2>${bars(ws)}` : ""}</section>
 <section class="do"><h2>${wt.length ? L("Do this first", "Empieza por esto") : L("Nothing to do", "Nada pendiente")}</h2>${wt.map((l) => `<div><span>${esc(l.name)}<small>${t(REASON[l.wait])}, ${t(l.when).toLowerCase()}</small></span><button data-a="answer" data-id="${l.id}">${L("Answer", "Contestar")}</button></div>`).join("") || `<p style="font-weight:500">${L("Every customer has an answer.", "Todos los clientes tienen respuesta.")}</p>`}</section></div>${ask()}</main></div>`;
}
function count() {
  if (still) return;
  const h = $(".won"),
    f = h.textContent,
    m = f.match(/[\d,]+/),
    n = +m[0].replace(/,/g, ""),
    its = $$(".fun text").map((e) => [e, +e.dataset.n]),
    t0 = performance.now();
  const st = (now) => {
    if (!h.isConnected) return;
    const p = Math.min(1, (now - t0) / 1200),
      q = 1 - (1 - p) ** 3;
    h.textContent = f.replace(m[0], Math.round(n * q).toLocaleString("en-US"));
    its.forEach(([e, v]) => (e.textContent = Math.round(v * q)));
    if (p < 1) requestAnimationFrame(st);
  };
  st(t0);
}

/* ---------- your CRM ---------- */
const ask = () =>
  NO_CONTACT
    ? ""
    : `<section class="ask"><div><h2>${L("Want this for your business?", "¿Quieres esto en tu negocio?")}</h2><p>${L("I set it up with your CRM, your rules and your prices.", "Lo armo con tu CRM, tus reglas y tus precios.")}</p></div>${contact("pb")}</section>`;
function vConn() {
  const b = B(),
    l = live(b).find((x) => x.v && x.slot && x.stage === 2) || live(b).find((x) => x.slot),
    c = CRMS[S.crm || 0],
    ls = l.msgs.filter((m) => m.f === "c").at(-1);
  const rows = [
    [L("Who", "Quién"), esc(l.name), 0],
    [L("What they want", "Qué quiere"), esc(t(l.need)) + (l.v ? ", " + usd(l.v) : ""), 1],
    [L("Where it is", "En qué etapa va"), t(b.stages[l.stage]), 2],
    [L("The chat", "La conversación"), `"${esc(t(ls.x))}"`, 3],
    [cap(t(b.visit)), cap(t(slotL(l.slot))), 4],
  ];
  return `<div class="v">${nav()}<main class="pg"><h1>${L("It works with the CRM you already use", "Funciona con el CRM que ya usas")}</h1><p class="ld">${L("Your team stays in the same place. The assistant saves everything there. Pick yours.", "Tu equipo sigue usando el mismo CRM y el asistente guarda todo ahí. Elige el tuyo.")}</p>
 <div class="crs" role="group" aria-label="CRM">${CRMS.map((x, i) => `<button data-a="crm" data-k="${i}" aria-pressed="${(S.crm || 0) === i}">${x[0]}</button>`).join("")}</div>
 <div class="mp"><div class="mh d">${L("In this app", "En esta app")}</div><span></span><div class="mh d">${L("In", "En")} ${c[0]}</div>${rows.map((x, i) => `<div class="ml"><small>${x[0]}</small>${x[1]}</div><i class="mt" style="--d:${i * 0.09}s"></i><div class="mr2" style="--d:${0.15 + i * 0.09}s">${c[1 + S.lang][x[2]]}</div>`).join("")}</div>
 <p class="ld hon">${L("Nothing is connected in this demo. These 7 connections are built and tested with simulated responses, and each one is checked with your real account before it goes live.", "En esta demo no hay nada conectado. Estas 7 conexiones están hechas y probadas con respuestas simuladas, y cada una se revisa con tu cuenta real antes de activarla.")}</p>${ask()}</main></div>`;
}

/* ---------- rules ---------- */
const PASS = [
  ["price", ["Asks for a price", "Pide un precio"]],
  ["upset", ["Is upset", "Está molesto"]],
  ["unsure", ["Asks something it does not know", "Pregunta algo que el asistente no sabe"]],
];
function rulesHTML() {
  const b = B(),
    R = b.rules,
    x = (a, k, l) =>
      `<span class="chip">${esc(t(l))}<button data-a="${a}" data-k="${k}" aria-label="${L("Remove", "Quitar")}: ${esc(t(l))}">${X_}</button></span>`;
  const tr = (k, l, n) =>
      `<button class="tr" role="switch" aria-checked="${R.can[k]}" data-a="can" data-k="${k}"><span class="tg"></span><span>${l}</span><small>${n}</small></button>`,
    miss = PASS.filter((p) => !R.pass.includes(p[0]));
  return `<h2>${L("A message is urgent when it mentions", "Un mensaje es urgente cuando menciona")}</h2><div class="chs">${R.urgent.map((u, i) => x("urx", i, u.l)).join("")}${S.add ? `<form class="ad" data-a="addw"><input name="w" maxlength="30" autocomplete="off" aria-label="${L("Word or phrase", "Palabra o frase")}" placeholder="${L("Word or phrase", "Palabra o frase")}"><button>${L("Add", "Añadir")}</button></form>` : `<button class="add" data-a="add">${L("Add", "Añadir")}</button>`}</div>
 <h2>${L("The assistant can", "El asistente puede")}</h2>${tr("first", L("Answer the first message", "Contestar el primer mensaje"), L("In 5 seconds", "En 5 segundos"))}${tr(
   "book",
   {
     roofing: L("Offer free times and book visits", "Ofrecer horarios y agendar visitas"),
     clinic: L("Offer free times and book appointments", "Ofrecer horarios y agendar citas"),
     agency: L("Offer free times and book calls", "Ofrecer horarios y agendar llamadas"),
   }[b.key],
   L(
     `${b.who
       .split(" ")
       .slice(0, b.med ? 3 : 1)
       .join(" ")}'s calendar`,
     `Agenda de ${b.who
       .split(" ")
       .slice(0, b.med ? 3 : 1)
       .join(" ")}`,
   ),
 )}${tr("remind", L("Send reminders", "Enviar recordatorios"), L("1 hour before", "1 hora antes"))}${tr("price", L("Give prices", "Dar precios"), R.can.price ? L("Only from your price list", "Solo de tu lista de precios") : L("You answer those", "Eso lo contestas tú"))}
 <h2>${L("Pass the chat to me when the customer", "Pásame el chat cuando el cliente")}</h2><div class="chs">${PASS.filter((p) =>
   R.pass.includes(p[0]),
 )
   .map((p) => x("pax", p[0], p[1]))
   .join(
     "",
   )}<span class="chip lk">${L("Asks for a person, always on", "Pide hablar con una persona (siempre activo)")}</span>${b.med ? `<span class="chip lk">${L("Asks for medical advice, always on", "Pide un consejo médico (siempre activo)")}</span>` : ""}${miss.map((p) => `<button class="add" data-a="paa" data-k="${p[0]}">${L("Add", "Añadir")}: ${t(p[1]).toLowerCase()}</button>`).join("")}</div>`;
}
function vRules() {
  const b = B();
  return `<div class="v">${nav()}<main class="ru"><div class="lf"><h1>${L("You decide what the assistant can do", "Tú decides qué puede hacer el asistente")}</h1><div id="rl">${rulesHTML()}</div></div><section class="tp"><h2>${L("Try your rules", "Prueba tus reglas")}</h2><p>${L("Write like a customer and see what happens. Nothing is sent.", "Escribe como un cliente y mira qué pasa. No se envía nada.")}</p><textarea id="ti" maxlength="300" aria-label="${L("Message", "Mensaje")}">${esc(S.tryT ?? t(b.tryT))}</textarea><ul aria-live="polite"></ul><button class="pill pw" data-a="trysend">${L("Send it as a test message", "Enviarlo como mensaje de prueba")}</button></section></main></div>`;
}
let lastTry;
function tryRules(force) {
  const e = $("#ti");
  if (!e) return;
  const x = e.value.trim(),
    b = B(),
    o = [],
    mk = (q) => `<span class="mk">${esc(q)}</span>`;
  if (x) {
    const p = plan(b, null, x, b.clock);
    if (p.stop)
      o.push([
        0,
        L("Stops writing", "Deja de escribir"),
        L("The customer asked for no more messages", "El cliente pidió no recibir más mensajes"),
      ]);
    else {
      o.push(
        p.urgent.length
          ? [0, L("Marked as urgent", "Marcado como urgente"), p.urgent.map((u) => mk(u.q)).join(" ")]
          : [0, L("Not urgent", "No es urgente"), L("Nothing on your urgent list", "No menciona nada de tu lista de urgentes")],
      );
      if (p.offer)
        o.push([
          0,
          p.offer.length > 1
            ? L("Offers two free times", "Ofrece dos horarios libres")
            : L("Offers a free time", "Ofrece un horario libre"),
          cap(p.offer.map((s) => t(slotL(s))).join(L(" or ", " o "))),
        ]);
      else if (p.book) o.push([0, L("Books the time", "Agenda el horario"), cap(t(slotL(p.book)))]);
      else if (p.reply && !p.pass) o.push([0, L("Answers", "Contesta"), esc(t(p.reply))]);
      if (p.price && b.rules.can.price && p.offer)
        o.push([0, L("Gives the price", "Da el precio"), L("From your price list", "De tu lista de precios")]);
      if (p.pass) o.push([1, L("Passed to you", "Te toca a ti"), t(REASON[p.pass])]);
    }
  }
  const h = o.map(([w, a, c]) => `<li class="${w ? "o" : ""}"><div><span class="d">${a}</span>${c}</div></li>`).join("");
  if (h !== lastTry || force === undefined || !$(".tp ul").innerHTML) {
    lastTry = h;
    $(".tp ul").innerHTML = h;
  }
}
function ruled() {
  $("#rl").innerHTML = rulesHTML();
  tryRules(1);
}

/* ---------- test lead ---------- */
function vSim() {
  return `<div class="sim v"><header class="nav"><span class="d co">${B().co}</span><button class="lnk" data-a="go" data-k="board">${L("Back to the board", "Volver al tablero")}</button></header><main class="sm"><svg class="tu"><path class="p0" fill="none" style="stroke:var(--k26)" stroke-width="28"/><path class="p1" fill="none" style="stroke:var(--l)" stroke-width="28"/><circle r="26" style="fill:#fff;stroke:var(--n)" stroke-width="6"/></svg><div class="sl_"></div><ol class="tl" aria-live="polite"></ol></main></div>`;
}
function runSim(o) {
  const b = B(),
    dup = b.leads.find((l) => l.raw && norm(l.name) === norm(o.name) && norm(t(l.raw)) === norm(t(o.m)));
  let l = dup;
  if (!dup) {
    b.clock++;
    l = newLead(b, o);
    l.raw = o.m;
    const txt = t(o.m),
      p = plan(b, l, txt, b.clock);
    l.msgs.push({ f: "c", x: Array.isArray(o.m) ? o.m : txt });
    log(b, l, [`Wrote from ${[SRC[l.src]].flat()[0]}`, `Llegó por: ${[SRC[l.src]].flat().at(-1)}`]);
    S.sim = { l, p, b, o, mode: "run" };
    apply(b, l, p);
    l.msgs.forEach((x) => (x.n = 0));
  } else S.sim = { l, b, o, dup: true, mode: "run" };
  S.sel = l.id;
  S.tab = l.stage;
  go("sim");
}
function markQ(x, qs) {
  let h = esc(x);
  for (const q of qs) {
    const e = esc(q);
    const i = h.indexOf(e);
    if (i >= 0 && !h.slice(0, i).match(/<mark>[^<]*$/)) h = h.slice(0, i) + "<mark>" + e + "</mark>" + h.slice(i + e.length);
  }
  return h;
}
function simLeft() {
  const m = S.sim,
    l = m.l;
  $(".sl_").innerHTML =
    m.mode === "own"
      ? `<h1>${L(`Write like a ${unit(1)}`, `Escribe como un ${unit(1)}`)}</h1><form class="own" data-a="own"><label>${L("Name", "Nombre")}<input name="n" maxlength="28" required autocomplete="off" value="${L("Sam Taylor", "Sam Torres")}"></label><label>${L("Message", "Mensaje")}<textarea name="m" maxlength="300" required placeholder="${esc(t(B().tryT))}"></textarea></label><div class="ac"><button class="pill pw">${L("Send", "Enviar")}</button></div></form>`
      : `<h1>${m.dup ? L("Same message, saved once", "Llegó dos veces, se guardó una") : L(`A ${unit(1)} writes to you`, `Un ${unit(1)} te escribe`)}</h1><div class="mc"><small>${esc(L(`${l.name}, from ${t(SRC[l.src])}`, `${l.name} (${t(SRC[l.src])})`))}</small>${markQ(
          t(m.o.m),
          (m.p?.urgent || []).map((u) => u.q),
        )}</div><p class="ex"></p><div class="ac"><button class="pill pw" data-a="test">${L("Send another message", "Enviar otro mensaje")}</button><button class="lnk" data-a="own">${L("Write my own message", "Escribir mi propio mensaje")}</button>${m.dup ? "" : `<button class="lnk" data-a="again">${L("Send this one twice", "Enviarlo otra vez")}</button>`}</div>`;
}
const wait = (ms) => new Promise((r) => setTimeout(r, still ? Math.min(ms, 60) : ms));
function addStep(o) {
  const e = document.createElement("li");
  e.className = o.c || "";
  e.innerHTML =
    (o.t ? `<time>${o.t}</time>` : "") +
    (o.c === "or" || o.nodot ? "" : "<u></u>") +
    (o.c === "or" ? `<div><span class="d">${o.h}</span>${o.p || ""}</div>` : (o.h ? `<span class="d">${o.h}</span>` : "") + (o.p || ""));
  $(".tl").append(e);
  return e;
}
let lit = 0,
  litT = 0;
function simPath() {
  const w = $(".sm");
  if (!w || S.sim?.mode !== "run") return;
  const r = w.getBoundingClientRect(),
    tl = $(".tl").getBoundingClientRect(),
    mc = $(".mc")?.getBoundingClientRect(),
    lis = $$(".tl li");
  if (!mc) return;
  const mob = innerWidth <= 860,
    x = (mob ? tl.left + 26 : tl.left - 54) - r.left,
    H = w.offsetHeight + 200,
    y0 = tl.top - r.top;
  let d;
  if (mob) d = `M${x} ${mc.bottom - r.top + 4 > y0 ? y0 : $(".ac").getBoundingClientRect().bottom - r.top + 24}V${H}`;
  else {
    const y = mc.top - r.top + mc.height / 2,
      xm = x - 100,
      ty = y0 - 14;
    d = `M${mc.right - r.left - 4} ${y}H${xm - 50}Q${xm} ${y} ${xm} ${y - 50}V${ty + 50}a50 50 0 0 1 100 0V${H}`;
  }
  $$(".tu path").forEach((p) => p.setAttribute("d", d));
  const p = $(".p1"),
    T = p.getTotalLength(),
    on = lis.filter((l) => l.classList.contains("on") && !l.classList.contains("cl")),
    last = on.at(-1);
  litT = last
    ? T - (H - (last.getBoundingClientRect().top - r.top + (last.classList.contains("big") ? 25 : last.classList.contains("or") ? 40 : 16)))
    : 0;
  simPath.T = T;
}
const fin = async (step) => {
  if (NO_CONTACT) return;
  await step(
    {
      nodot: 1,
      ns: 1,
      c: "cl",
      p: `<span class="d">${L("Want this for your business?", "¿Quieres esto en tu negocio?")}</span>${L("I set it up with your CRM, your rules and your prices.", "Lo armo con tu CRM, tus reglas y tus precios.")}<br>${contact("pw")}`,
    },
    10,
  );
};
let raf;
function simDraw() {
  cancelAnimationFrame(raf);
  const st = () => {
    const p = $(".p1");
    if (!p) return;
    lit += still ? litT - lit : (litT - lit) * 0.09;
    if (Math.abs(litT - lit) < 0.5) lit = litT;
    p.style.strokeDasharray = `${lit} ${simPath.T + 99}`;
    try {
      const q = p.getPointAtLength(lit),
        c = $(".tu circle");
      c.setAttribute("cx", q.x);
      c.setAttribute("cy", q.y);
      c.style.fill = S.sim?.l?.wait && S.sim.end ? "var(--c)" : "#fff";
    } catch {
      // A path without length yet, on the first frame.
    }
    raf = requestAnimationFrame(st);
  };
  st();
}
async function simStart() {
  const m = S.sim;
  simLeft();
  if (m.mode === "own") {
    $(".tu").style.display = "none";
    $(".own textarea").focus();
    return;
  }
  lit = 0;
  litT = 0;
  simPath();
  simDraw();
  const ok = () => S.sim === m && S.view === "sim",
    { l, p } = m;
  const step = async (o, ms = 850) => {
    if (!ok()) return null;
    const e = addStep(o);
    simPath();
    await wait(40);
    if (!ok()) return null;
    e.classList.add("on");
    simPath();
    if (!o.ns && (innerWidth <= 860 || e.getBoundingClientRect().bottom > innerHeight - 20))
      e.scrollIntoView({ block: innerWidth <= 860 ? "center" : "nearest", behavior: still ? "auto" : "smooth" });
    await wait(ms);
    return e;
  };
  const time = (n) => `${n} s`;
  await wait(700);
  await step({
    t: time(0),
    h: L("Message arrives", "Llega el mensaje"),
    p: L("Saved once, even if it is sent twice", "Se guarda una vez, aunque llegue dos veces"),
  });
  if (m.dup) {
    m.end = 1;
    await step({
      t: time(1),
      h: L("Already here", "Ya estaba aquí"),
      p: esc(
        L(
          `${l.name} sent the same message before. No new lead, no second answer.`,
          `${l.name} ya envió este mensaje. No se crea otro cliente ni otra respuesta.`,
        ),
      ),
      c: "big",
    });
    await step({ nodot: 1, p: `<button class="pill pw" data-a="open" data-id="${l.id}">${L("Open the chat", "Abrir el chat")}</button>` });
    return;
  }
  await step({
    t: time(1),
    h: L("Not a duplicate", "No está repetido"),
    p: L("No other lead with this message", "Ningún otro cliente con este mensaje"),
  });
  if (!p.stop) {
    $(".mc")?.classList.add("lit");
    if (ok() && p.urgent.length)
      $(".ex").innerHTML =
        L("The marked words are on your urgent list. ", "Las palabras marcadas están en tu lista de urgentes. ") +
        `<button data-a="go" data-k="rules">${L("Change the rules", "Cambiar las reglas")}</button>`;
    await step({
      t: time(2),
      h: p.urgent.length ? L("Marked as urgent", "Marcado como urgente") : L("Not urgent", "No es urgente"),
      p: p.urgent.length
        ? esc(p.urgent.map((u, i) => (i ? t(u.l).toLowerCase() : t(u.l))).join(", "))
        : L("Nothing on your urgent list", "No menciona nada de tu lista de urgentes"),
    });
  }
  if (!ok()) return;
  if (p.reply) {
    const h = $(".sim h1");
    h.innerHTML = L("Answered<br>in <span>0</span> seconds", "Contestado<br>en <span>0</span> segundos");
    const s = $("span", h);
    for (let i = 1; i <= 5; i++)
      setTimeout(
        () => {
          if (s.isConnected) s.textContent = i;
        },
        still ? 0 : i * 130,
      );
    await step(
      { t: time(5), c: "big", h: L("First answer sent", "Primera respuesta enviada"), p: `<span class="say">${esc(t(p.reply))}</span>` },
      1300,
    );
  }
  await simEnd(m, p, step, ok);
}
async function simEnd(m, p, step, ok) {
  const { l, b } = m;
  if (!ok()) return;
  const passed = async (r) => {
    m.end = 1;
    await step({
      c: "or",
      h: L("Passed to you", "Te toca a ti"),
      p: `${t(REASON[r])}<br><button class="ans" data-a="answer" data-id="${l.id}">${esc(L(`Answer ${fn(l)}`, `Contestar a ${fn(l)}`))}</button>`,
    });
  };
  if (p.stop) {
    m.end = 1;
    await step({
      c: "big",
      h: L("Stops writing", "Deja de escribir"),
      p: L("The customer asked for no more messages.", "El cliente pidió no recibir más mensajes."),
    });
    return;
  }
  if (p.book) {
    await step({
      c: "big",
      h: both([(v) => cap(v) + " booked", (v) => cap(v) + " agendada"], b.visit)[S.lang],
      p: `${cap(t(slotL(p.book)))} ${L("with", "con")} ${b.who}`,
    });
    if (b.rules.can.remind)
      await step({
        c: "fu",
        h: L("Reminder", "Recordatorio"),
        p: L(`Will go out at ${clockT(p.book[1] - 60)}`, `Saldrá a las ${clockT(p.book[1] - 60)}`),
      });
    await step({
      nodot: 1,
      p: `<span class="opts"><button data-a="open" data-id="${l.id}">${L("Open the chat", "Abrir el chat")}</button><button data-a="go" data-k="cal">${L("See it in the calendar", "Verlo en la agenda")}</button></span>`,
    });
    m.end = 1;
    await fin(step);
    return;
  }
  if (p.pass) {
    await passed(p.pass);
    if (!p.offer) {
      await fin(step);
      return;
    }
  }
  if (p.offer && ok()) {
    const say = async (txt) => {
      if (!ok() || m.busy) return;
      m.busy = 1;
      const s = t(txt);
      b.clock += 2;
      l.msgs.push({ f: "c", x: txt });
      b.clock++;
      if (l.stage === 0) l.stage = 1;
      const q = plan(b, l, s, b.clock);
      if (q.book || !q.pass) l.wait = q.pass ? l.wait : p.pass && q.book ? p.pass : l.wait;
      const w = l.wait;
      apply(b, l, q);
      if (!q.pass && w) l.wait = w;
      l.msgs.forEach((x) => (x.n = 0));
      S.tab = l.stage;
      await step(
        {
          nodot: 1,
          p: `<small style="display:block;margin-bottom:7px">${esc(L(`3 minutes later, ${fn(l)} writes`, `3 minutos después, ${fn(l)} escribe`))}</small><span class="cus">${esc(s)}</span>`,
        },
        1000,
      );
      if (!q.book && q.reply) await step({ h: L("Answered", "Contestado"), p: `<span class="say">${esc(t(q.reply))}</span>` });
      m.busy = 0;
      await simEnd(m, q, step, ok);
    };
    m.say = say;
    if (m.o.pick !== undefined && !m.done) {
      m.done = 1;
      await wait(500);
      await say(both([(x) => cap(x) + " please!", (x) => "¡" + cap(x) + ", por favor!"], slotL(p.offer[m.o.pick])));
    } else {
      m.opts = [
        ...p.offer.map((s) => both([(x) => cap(x) + " please", (x) => cap(x) + " por favor"], slotL(s))),
        ...(p.pass === "price" || p.price ? [] : [["How much will it cost?", "¿Cuánto va a costar?"]]),
        ["I want to talk to a person", "Quiero hablar con una persona"],
      ];
      await step({
        nodot: 1,
        p: `${esc(L(`Now answer as ${fn(l)}`, `Ahora contesta como ${fn(l)}`))}<span class="opts">${m.opts.map((o, i) => `<button data-a="pick" data-k="${i}">${esc(t(o))}</button>`).join("")}</span>`,
      });
    }
    return;
  }
  if (!p.pass)
    await step({
      nodot: 1,
      p: `<button class="pill pw" data-a="open" data-id="${l.id}">${L("Continue the chat", "Seguir en el chat")}</button>`,
    });
}

/* ---------- tour ---------- */
const TOUR = [
  [
    "board",
    ".card.w",
    ["Orange is for you", "Lo naranja es para ti"],
    [
      "The assistant answers everybody. When it should not decide, the lead turns orange.",
      "El asistente contesta a todos. Cuando algo te toca a ti, el cliente se pone naranja.",
    ],
  ],
  [
    "file",
    ".why",
    ["It says why", "Te dice por qué"],
    [
      "Open a lead to see the reason, the history and the chat. You can take over at any time.",
      "Abre un cliente y ves la razón, el historial y el chat. Puedes contestar tú cuando quieras.",
    ],
  ],
  [
    "rules",
    ".tp",
    ["You make the rules", "Tú pones las reglas"],
    [
      "Turn things on or off and try a message. The assistant changes right away.",
      "Enciende o apaga cosas y prueba un mensaje. El asistente cambia al momento.",
    ],
  ],
  [
    "rep",
    ".do",
    ["It says what to do first", "Te dice qué hacer primero"],
    ["The report counts every lead, also the ones you send now.", "El reporte cuenta a todos los clientes, también los que envías ahora."],
  ],
  [
    "board",
    ".act .pill",
    ["Now you try", "Ahora prueba tú"],
    ["Send a test message and watch every step.", "Envía un mensaje de prueba y mira cada paso."],
  ],
];
function tour(i) {
  const e = $("#tour");
  $$(".spot").forEach((x) => x.classList.remove("spot"));
  if (i >= TOUR.length || i < 0) {
    e.innerHTML = "";
    return;
  }
  const [v, s, h, p] = TOUR[i];
  const w = waiting()[0];
  if (w) S.sel = w.id;
  if (S.view !== v) go(v);
  const x = $(s);
  if (x) {
    x.classList.add("spot");
    x.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }
  e.innerHTML = `<div class="bx" role="dialog" aria-label="${L("Tour", "Recorrido")}"><span class="d">${t(h)}</span><p>${t(p)}</p><div class="rw"><button class="pill pw" data-a="tn" data-k="${i + 1}">${i === TOUR.length - 1 ? L("Start", "Empezar") : L("Next", "Siguiente")}</button>${i < TOUR.length - 1 ? `<button class="lnk" data-a="tn" data-k="99">${L("Close", "Cerrar")}</button>` : ""}<span>${i + 1} / ${TOUR.length}</span></div></div>`;
  $("#tour .pw").focus({ preventScroll: true });
}

/* ---------- events ---------- */
const A = {
  go: (e) => go(e.dataset.k),
  lang: (e) => {
    S.lang = +e.dataset.k;
    S.tryT = null;
    try {
      localStorage.setItem("crm-lang", L("en", "es"));
    } catch {
      // Storage blocked: the language lasts until the page closes.
    }
    render();
  },
  biz: (e) => {
    if (e.dataset.k === S.biz) return;
    S.biz = e.dataset.k;
    S.sel = null;
    S.tryT = null;
    S.tab = 0;
    S.add = null;
    S.q = "";
    S.lostOpen = 0;
    S.more = {};
    if (S.view === "file") S.view = "board";
    render();
  },
  card: (e) => {
    S.sel = e.dataset.id;
    S.role = by(S.sel).wait ? "o" : "c";
    if (innerWidth > 1180 && by(S.sel).wait) {
      $(".cm input").value = "";
      updBoard();
    } else go("file");
  },
  open: (e) => go("file", { sel: e.dataset.id }),
  answer: (e) => {
    S.role = "o";
    if (innerWidth > 1180 && S.view === "board") {
      S.sel = e.dataset.id;
      updBoard();
    } else go("file", { sel: e.dataset.id });
    if (innerWidth <= 860) return;
    const i = $(".cm input"),
      first = sugs(by(S.sel))[0];
    i.value = first ? t(first) : "";
    i.focus({ preventScroll: true });
  },
  more: (e) => {
    S.more[S.biz + e.dataset.k] = 1;
    updBoard();
  },
  tab: (e) => {
    S.tab = +e.dataset.k;
    updBoard(true);
  },
  role: (e) => {
    S.role = e.dataset.k;
    fillChat();
  },
  sug: (e) => {
    const i = $(".cm input");
    if (S.role === "o") {
      i.value = e.textContent;
      i.focus();
    } else send(e.textContent);
  },
  auto: () => {
    const l = by(S.sel);
    if (l.stop || l.lost) return;
    l.rt = (l.rt || 0) + 1;
    l.ctyp = false;
    l.auto = !l.auto;
    if (l.auto) {
      l.wait = null;
      S.role = "c";
    } else S.role = "o";
    log(
      B(),
      l,
      l.auto ? ["The assistant is answering again", "El asistente vuelve a contestar"] : ["You took over the chat", "Tomaste el chat"],
    );
    upd();
  },
  stage: (e) => move(by(S.sel), +e.dataset.k),
  urg: () => {
    const l = by(S.sel);
    if (l.urgent.length) {
      l.urgent = [];
      log(B(), l, ["You marked it as not urgent", "Lo marcaste como no urgente"]);
    } else {
      l.urgent = [{ l: ["You marked it as urgent", "Tú lo marcaste como urgente"] }];
      log(B(), l, ["You marked it as urgent", "Lo marcaste como urgente"]);
    }
    upd();
  },
  block: (e) => {
    const k = e.dataset.k,
      b = B();
    if (b.book[k]) delete b.book[k];
    else b.book[k] = "x";
    render();
    $(`[data-k="${k}"]`)?.focus({ preventScroll: true });
  },
  can: (e) => {
    const k = e.dataset.k;
    B().rules.can[k] = !B().rules.can[k];
    ruled();
    $(`[data-a=can][data-k=${k}]`).focus();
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
    if (x) runSim({ name: L("Sam Taylor", "Sam Torres"), need: ["Test message", "Mensaje de prueba"], src: 1, m: x, mine: 1 });
    else $("#ti").focus();
  },
  test: () => {
    const b = B();
    let s = b.samples[b.sn % b.samples.length];
    b.sn++;
    const r = Math.floor((b.sn - 1) / b.samples.length);
    if (r) s = { ...s, name: s.n.split(" ")[0] + " " + ["Hill", "Stone", "Lake", "Reed", "Fox"][(r - 1) % 5] + (r > 5 ? " " + r : "") };
    runSim({ name: s.name || s.n, need: s.need, src: s.src, m: s.m, pick: s.pick });
  },
  own: () => {
    S.sim = { mode: "own" };
    go("sim");
  },
  again: () => runSim(S.sim.o),
  pick: (e) => {
    const m = S.sim;
    if (m.busy) return;
    const o = m.opts[+e.dataset.k];
    e.closest("li").remove();
    $(".tl .cl")?.remove();
    simPath();
    m.say(o);
  },
  lost: () => {
    S.lostOpen = !S.lostOpen;
    updBoard();
  },
  win: (e) => {
    move(by(e.dataset.id), 3);
  },
  crm: (e) => {
    S.crm = +e.dataset.k;
    const y = scrollY;
    render();
    $(".mp").classList.add("go");
    scrollTo(0, y);
    $(`[data-a=crm][data-k="${S.crm}"]`).focus({ preventScroll: true });
  },
  lose: () => {
    S.lose = !S.lose;
    upd();
  },
  lwhy: (e) => {
    S.lose = 0;
    lose(by(S.sel), WHYLOST[+e.dataset.k]);
  },
  back: () => {
    const l = by(S.sel);
    l.lost = null;
    log(B(), l, ["You brought it back", "Lo recuperaste"]);
    upd();
  },
  tour: () => tour(0),
  tn: (e) => tour(+e.dataset.k),
};
document.addEventListener("click", (ev) => {
  const e = ev.target.closest("[data-a]");
  if (!e || e.tagName === "FORM") return;
  A[e.dataset.a]?.(e);
});
document.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = ev.target,
    a = f.dataset.a;
  if (a === "send") {
    if (send(f.m.value)) f.m.value = "";
  } else if (a === "addw") {
    const w = f.w.value.trim();
    if (w && !B().rules.urgent.some((u) => norm(t(u.l)) === norm(w))) B().rules.urgent.push({ l: w, word: w });
    S.add = null;
    ruled();
  } else if (a === "own") {
    const n = f.n.value.trim(),
      m = f.m.value.trim();
    if (n && m) runSim({ name: n, need: ["Test message", "Mensaje de prueba"], src: 1, m, mine: 1 });
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "q") {
    S.q = e.target.value.trim();
    if (S.q) {
      const i = B().stages.findIndex((_, i) => live(B()).some((l) => l.stage === i && !l.wait && hit(l)));
      if (i >= 0) S.tab = i;
    }
    updBoard(true);
    sizeBg();
  } else if (e.target.id === "ti") {
    S.tryT = e.target.value;
    tryRules(1);
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".card")) {
    e.preventDefault();
    A.card(e.target);
  }
  if (e.key === "Escape") {
    if ($("#tour").innerHTML) tour(-1);
    else if (S.add) {
      S.add = null;
      ruled();
    }
  }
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
  const c = drag && e.target.closest?.(".co4,.co5");
  $$(".over").forEach((x) => x !== c && x.classList.remove("over"));
  if (c) {
    e.preventDefault();
    c.classList.add("over");
  }
});
document.addEventListener("drop", (e) => {
  const c = drag && e.target.closest?.(".co4,.co5");
  if (c) {
    e.preventDefault();
    const l = by(drag);
    drag = null;
    c.classList.remove("over");
    if (l) {
      if (+c.dataset.st === 4) {
        if (!l.lost) lose(l, WHYLOST[3]);
      } else move(l, +c.dataset.st);
    }
  }
});
let rz,
  lw = innerWidth;
addEventListener("resize", () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    const x = lw <= 860 !== innerWidth <= 860;
    lw = innerWidth;
    if (x && ["cal", "rep"].includes(S.view)) render();
    else if (S.view === "board") sizeBg();
    else if (S.view === "file") updFile();
    else if (S.view === "sim") simPath();
  }, 120);
});
document.fonts?.ready.then(() => {
  if (S.view === "board") sizeBg();
  else if (S.view === "sim") simPath();
});
render();
