/* The engine of the demo: the customers, what the assistant does with a message, and what you do. No screens here. */
import { BIZ, REASON, SRC, canDefault, passDefault } from "./businesses.js";
import { CHAT, GONE, WHYLOST } from "./conversations.js";
import { amount, both, cap, clockT, join, plan, slotL, tongue } from "./assistant.js";

export const S = { biz: "roofing", lang: 0, view: "today", sel: null, role: "c", tab: 0, sim: null, add: null, tryT: null, nid: 0, fresh: null, q: "" };
export const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
/* The screens put here how to draw again and how to say something. */
export const on = { change: () => {}, say: () => {} };
const upd = () => on.change(),
  toast = (x) => on.say(x);
export const L = (a, b) => (S.lang ? b : a),
  t = (x) => (Array.isArray(x) ? x[S.lang] : (x ?? ""));
export const usd = (n) => "$" + Math.round(n).toLocaleString("en-US"),
  B = () => BIZ[S.biz],
  by = (id) => B().leads.find((l) => l.id === id);
export const fn = (l) => l.name.split(" ")[0];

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
    l.at = tm;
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
export const live = (b) => b.leads.filter((l) => !l.lost),
  unit = (n) => t(B().w[n === 1 ? 0 : 1]);
export const waiting = () => B().leads.filter((l) => l.wait && !l.lost);
export const log = (b, l, x, s, fu) => l.hist.push({ t: clockT(b.clock), l: x, s, fu });
export const setWait = (l, r) => {
  l.wait = r;
  if (r) l.at = B().clock;
  l.when = ["Just now", "Ahora"];
  if (r) l.auto = false;
};
export const tagOf = (l) =>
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
export const valOf = (l) =>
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
export function newLead(b, o) {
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
    at: b.clock,
    isNew: true,
    mine: o.mine,
  };
  b.leads.unshift(l);
  return l;
}
export function bookSlot(b, l, sl) {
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
/* Reads a message and decides, in the language of who wrote it: a ready sentence comes in both, and typed text in one. */
export function decide(b, l, text) {
  const p = plan(b, l, t(text), b.clock);
  if (typeof text === "string") l.tongue = tongue(text) ?? l.tongue;
  if (p.reply && l.tongue !== undefined) p.reply = p.reply[l.tongue];
  return p;
}
/* Applies a plan to a lead. This is the only place where the assistant changes data. */
export function apply(b, l, p) {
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
  if (p.no) {
    l.tag = ["Not interested", "No le interesa"];
    log(b, l, l.tag, ["No more follow-ups", "Sin más seguimientos"]);
  }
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
export function lose(l, w) {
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
export function customerSays(b, l, text, done) {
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
      if (l.auto) apply(b, l, decide(b, l, text));
      upd();
      done?.();
    },
    still ? 50 : 1100,
  );
}
export function ownerSays(b, l, text) {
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
export function move(l, st) {
  if (l.stage === st && !l.lost) return;
  const b = B();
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
  if (st === 3)
    toast([`${l.name}: ${b.stages[3][0]}. The report is up to date.`, `${l.name}: ${b.stages[3][1]}. El reporte ya se actualizó.`]);
}


/* ---------- what to say next ---------- */
export function sugs(l) {
  const b = B();
  if (S.role === "o") {
    const n = fn(l);
    if (l.stop) return [];
    if (l.wait === "price" || (l.wait === "unsure" && b.quoteStage)) return [b.ownerPrice.map((x) => x.replace("{n}", n))];
    if (l.wait === "medical")
      return [[`Hi ${n}, the doctor will call you in 10 minutes.`, `Hola ${n}, la doctora te llamará en 10 minutos.`]];
    if (l.wait === "cancel")
      return [
        [
          `Hi ${n}, your ${b.visit[0]} is cancelled. Do you want another day?`,
          `Hola ${n}, ya cancelé tu ${b.visit[1]}. ¿Quieres otro día?`,
        ],
      ];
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

export const whyT = (l) =>
  ({
    price: L("Your rules say that only you give prices.", "Tus reglas dicen que solo tú das precios."),
    medical: L("The assistant never gives medical advice.", "El asistente nunca da consejos médicos."),
    person: L("Any customer can ask for a person at any time.", "Cualquier cliente puede pedir hablar con una persona."),
    nofirst: L("The first answer is off in your rules.", "En tus reglas apagaste la primera respuesta."),
    nobook: L("Booking is off in your rules.", "En tus reglas apagaste las citas."),
    cancel: L("The assistant can book, and only you cancel.", "El asistente agenda, pero solo tú cancelas."),
    yes: L("Write the next step and move the lead to Won.", "Dile cuál es el siguiente paso y muévelo a Ganado."),
    wrote: L("You are answering this chat, not the assistant.", "Este chat lo contestas tú, no el asistente."),
  })[l.wait] || L("The assistant did not guess. It asked for you.", "El asistente no quiso adivinar y te lo pasó a ti.");

