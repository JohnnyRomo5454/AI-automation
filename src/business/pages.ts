import { randomUUID } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { MODULE_NAMES } from "../client/index.ts";
import { formatMoney, invoiceTotal, type PostgresCrm } from "../core/index.ts";
import { esc, type View } from "../panel/server.ts";
import { engine, usage, options } from "./engine.ts";
import type { Person } from "./database.ts";

const spanish = [
  "Captura de contactos",
  "Respuesta inmediata",
  "Seguimientos",
  "Citas",
  "Reporte semanal",
  "Verificación de pagos",
  "Facturación",
  "Cobros",
  "Horas de trabajo",
  "Calificación con IA",
  "Bot de WhatsApp",
  "Limpieza de contactos",
  "Reactivación",
  "Reseñas de Google",
  "Resumen de conversaciones",
];
export async function page(crm: PostgresCrm, tx: Transaction, p: Person, v: View) {
  const { en, url, notice } = v,
    owner = p.role === "owner",
    path = url.pathname,
    id = url.searchParams.get("id") ?? "";
  const t = (es: string, english: string) => (en ? english : es);
  const label = (n: string) => (en ? n.replaceAll("-", " ") : (spanish[MODULE_NAMES.findIndex((x) => x === n)] ?? n));
  const menu: Record<string, string> = {
    "/": t("Inicio", "Home"),
    "/clients": t("Contactos", "Contacts"),
    "/deals": t("Tratos", "Deals"),
    "/tasks": t("Tareas", "Tasks"),
    "/calendar": t("Citas", "Appointments"),
    "/inbox": t("Conversaciones", "Conversations"),
    "/reports": t("Reportes", "Reports"),
  };
  if (owner) {
    menu["/modules"] = t("Automatizaciones", "Automations");
    menu["/settings"] = t("Ajustes", "Settings");
    if (path === "/pdf") {
      const deal = await crm.getDeal(id);
      const [doc] = (
        await tx.query<{ pdf: Uint8Array }>("select pdf from documents where number=$1", [deal.customFields.invoice_number])
      ).rows;
      if (!doc) throw new Error();
      return Buffer.from(doc.pdf);
    }
  }
  if (!Object.hasOwn(menu, path)) throw new Error();
  const link = (to: string, body: string) =>
    `<a ${path === to ? 'aria-current="page"' : ""} href="${esc(to + (en ? (to.includes("?") ? "&" : "?") + "lang=en" : ""))}">${esc(body)}</a>`;
  const section = (title: string, body: string) =>
    `<section><h2>${esc(title)}</h2>${body || `<span class="muted">${t("Sin registros", "No records")}</span>`}</section>`;
  const hidden = (key: string, value: string) => `<input type="hidden" name="${key}" value="${esc(value)}">`;
  const field = (name: string, title: string, type = "text", value = "", required = true) =>
    `<label>${esc(title)}<input name="${name}" type="${type}" value="${esc(value)}" ${required ? "required" : ""}></label>`;
  const area = (name: string, title: string, value = "") =>
    `<label>${esc(title)}<textarea name="${name}" rows="3" required>${esc(value)}</textarea></label>`;
  const select = (name: string, title: string, items: string[][], current = "") =>
    `<label>${esc(title)}<select name="${name}" required>${items.map(([key, value]) => `<option value="${esc(key)}" ${key === current ? "selected" : ""}>${esc(value)}</option>`).join("")}</select></label>`;
  const form = (op: string, title: string, content = "", target = "") =>
    `<form method="post" autocomplete="off" ${op === "import" ? 'enctype="multipart/form-data"' : ""}>${hidden("op", op) + hidden("key", randomUUID()) + (target ? hidden("id", target) : "")}${content}<button>${esc(title)}</button></form>`;
  const details = (title: string, body: string) => `<details><summary>${esc(title)}</summary>${body}</details>`;
  const used = await usage(tx);
  const meter = `<div class="meter ${used >= 400 ? "warning" : ""}"><div><b>${used} / 500</b> ${t("mensajes salientes", "outgoing messages")} · ${used >= 500 ? t("Límite alcanzado", "Limit reached") : used >= 400 ? t("Aviso de consumo", "Usage alert") : t("Mes actual", "Current month")}</div><progress max="500" value="${used}"></progress></div>`;
  const header = `<nav>${Object.entries(menu)
    .map(([to, title]) => link(to, title))
    .join(
      "",
    )}</nav><div class="topline"><div><small>${t("SIMULACIÓN", "SIMULATION")} · ${esc(p.name)}</small><h1>${menu[path]}</h1></div>${meter}</div>${notice && path !== "/settings" ? section(t("Resultado", "Result"), esc(notice)) : ""}`;
  const s = owner ? await options(tx) : undefined;
  const users = await crm.listUsers({ active: true });
  const assignee = owner
    ? select(
        "owner",
        t("Responsable", "Owner"),
        users.map((u) => [u.id, u.name]),
        p.id,
      )
    : "";
  const name = field("name", t("Nombre", "Name")),
    email = field("email", "Email", "email");
  const phone = field("phone", t("Teléfono", "Phone"), "tel", "", false);
  const text = field("text", t("Título", "Title"));
  const save = t("Guardar", "Save");
  if (path === "/settings" && s) {
    const settings =
      field("zone", t("Zona horaria", "Time zone"), "text", s.zone) +
      field("start", t("Apertura", "Opens"), "time", s.start) +
      field("end", t("Cierre", "Closes"), "time", s.end) +
      field("days", t("Días de seguimiento", "Follow-up days"), "text", s.days.join(",")) +
      select(
        "language",
        t("Idioma del negocio", "Business language"),
        [
          ["es", "Español"],
          ["en", "English"],
        ],
        s.language,
      );
    const switches = MODULE_NAMES.map(
      (n) =>
        `<article><label><input type="checkbox" name="${n}" ${s.enabled.includes(n) ? "checked" : ""}>${esc(label(n))}</label>${details(t("Opciones", "Options"), area("config-" + n, "JSON", JSON.stringify(s.config[n] ?? {}, null, 2)))}</article>`,
    ).join("");
    return (
      header +
      section(
        t("Equipo", "Team"),
        users
          .map((u) =>
            u.id === p.id ? esc(u.name) : details(u.name, form("deactivate", t("Desactivar acceso", "Disable access"), "", u.id)),
          )
          .join("") +
          (notice
            ? `<p>${t("Código privado de un uso · 48 horas", "Private single-use code · 48 hours")}</p><code>${esc(notice)}</code>`
            : "") +
          details(t("Invitar empleado", "Invite employee"), form("invite", t("Invitar", "Invite"), name + email)),
      ) +
      section(
        t("Paquete único", "All-inclusive plan"),
        t(
          "US$349 de instalación · US$69 al mes · 500 mensajes salientes",
          "US$349 setup · US$69 per month · 500 outgoing messages",
        ),
      ) +
      form(
        "settings",
        save,
        section(t("Horario y preferencias", "Hours and preferences"), `<div class="grid">${settings}</div>`) +
          section(
            t("Módulos", "Modules"),
            `<p>${t("El bot requiere captura y citas. Las opciones vacías usan los valores predeterminados.", "The bot needs capture and appointments. Empty options use the defaults.")}</p><div class="grid">${switches}</div>`,
          ),
      )
    );
  }
  const contacts = await crm.listContacts();
  const person = (key: string) => contacts.find((c) => c.id === key)?.firstName ?? "—";
  const card = (key: string) => link("/clients?id=" + key, person(key));
  const pick = select(
    "id",
    t("Contacto", "Contact"),
    contacts.map((c) => [c.id, c.firstName]),
    id,
  );
  const rows = (
    await tx.query<{ contact: string; direction: string; body: string; seq: string; stamp: string }>(
      "select contact,direction,body,seq::text,to_char(created at time zone 'UTC','YYYY-MM-DD HH24:MI') stamp from messages order by messages.seq",
    )
  ).rows;
  const openChat = (key: string) => link("/inbox?id=" + key, t("Conversación", "Conversation"));
  const newMessage = area("text", t("Mensaje", "Message"));
  if (path === "/modules" && s) {
    const history = (
      await tx.query<{ module: string; outcome: string; stamp: string }>(
        "select module,outcome,to_char(created at time zone 'UTC','YYYY-MM-DD HH24:MI') stamp from (select *,row_number() over(partition by module order by seq desc) as rank from history) recent where rank<=50 order by seq desc",
      )
    ).rows;
    const jobs = [
      "follow-up",
      "appointments",
      "weekly-report",
      "collections",
      "deal-to-invoice",
      "staff-hours",
      "crm-cleanup",
      "cold-reactivation",
      "google-reviews",
      "whatsapp-ai-bot",
    ];
    return (
      header +
      link("/settings", t("Configurar módulos", "Configure modules")) +
      `<p class="muted">${t("Últimas 50 entradas por módulo · Δ cambios en el CRM · ✉ salidas simuladas", "Last 50 entries per module · Δ CRM changes · ✉ simulated deliveries")}</p>` +
      (s.enabled.includes("staff-hours")
        ? details(t("Registrar horas", "Log hours"), form("hours", save, phone + newMessage))
        : "") +
      `<div class="grid">${MODULE_NAMES.map((n) =>
        section(
          label(n),
          `<small>${s.enabled.includes(n) ? t("Activo", "On") : t("Apagado", "Off")}</small>` +
            (jobs.includes(n) && s.enabled.includes(n) ? form("job", t("Ejecutar ahora", "Run now"), "", n) : "") +
            details(
              t("Historial", "History"),
              history
                .filter((r) => r.module === n)
                .map((r) => `<p>${esc(r.stamp)} UTC · ${esc(r.outcome)}</p>`)
                .join("") || "—",
            ),
        ),
      ).join("")}</div>`
    );
  }
  const tasks = await crm.listTasks(),
    visits = await crm.listAppointments(),
    deals = await crm.listDeals();
  function taskText(text = "") {
    return esc(
      en
        ? text
        : text
            .replace(/^Review and send (\S+)$/, "Revisar y enviar $1")
            .replace("A person checks documents before they go out", "Revisa el documento antes del envío")
            .replace(/^File: /m, "Archivo · ")
            .replace(/^Subject: /m, "Asunto · "),
    );
  }
  const taskRows = tasks
    .filter((x) => x.status === "open")
    .map(
      (x) =>
        `<article><b>${taskText(x.title)}</b><p>${taskText(x.description)}</p>${x.target?.type === "contact" ? card(x.target.id) : ""} ${x.dueAt ? esc(x.dueAt.slice(0, 16).replace("T", " ")) + " UTC" : ""}${form("done", t("Completar", "Complete"), "", x.id)}</article>`,
    )
    .join("");
  const calendar = visits
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(
      (a) =>
        `<article><small>${esc(a.startsAt.slice(0, 16).replace("T", " "))} UTC</small><h2>${esc(a.title)}</h2>${card(a.contactId)} · ${esc(en ? a.status : { scheduled: "Programada", confirmed: "Confirmada", completed: "Completada", cancelled: "Cancelada", no_show: "Ausente" }[a.status])}${details(
          t("Cambiar estado", "Change status"),
          form(
            "status",
            save,
            select("status", t("Estado", "Status"), [
              ["confirmed", t("Confirmada", "Confirmed")],
              ["completed", t("Completada", "Completed")],
              ["no_show", t("Ausente", "No show")],
              ["cancelled", t("Cancelada", "Cancelled")],
            ]),
            a.id,
          ),
        )}</article>`,
    )
    .join("");
  const create = (op: string, title: string, fields: string) =>
    details(title, contacts.length ? form(op, save, pick + fields) : link("/clients", t("Añade un contacto", "Add a contact")));
  if (path === "/tasks")
    return (
      header +
      create(
        "task",
        t("Nueva tarea", "New task"),
        text + field("date", t("Vence · UTC", "Due · UTC"), "datetime-local", "", false),
      ) +
      section(t("Pendientes", "Open"), taskRows)
    );
  if (path === "/calendar")
    return (
      header +
      create(
        "appointment",
        t("Nueva cita", "Book appointment"),
        text + field("date", t("Fecha y hora · UTC", "Date and time · UTC"), "datetime-local"),
      ) +
      section(t("Agenda", "Schedule"), calendar)
    );
  const stages = await crm.listStages(),
    stageName = (n: string) =>
      en
        ? n
        : ((
            { New: "Nuevo", Contacted: "Contactado", Proposal: "Propuesta", Won: "Ganado", Lost: "Perdido" } as Record<
              string,
              string
            >
          )[n] ?? n);
  const money = (n: number) => esc(formatMoney(n, "USD", en ? "en" : "es"));
  if (path === "/deals") {
    return (
      header +
      create("deal", t("Nuevo trato", "New deal"), text + field("amount", t("Importe USD", "Amount USD"))) +
      `<div class="board">${stages
        .map((stage) =>
          section(
            stageName(stage.name),
            deals
              .filter((d) => d.stageId === stage.id)
              .map((d) => {
                const bill = d.customFields.invoice_number;
                return `<article><b>${esc(d.title)}</b><p>${money(d.amount)}</p>${card(d.contactId)}${details(
                  t("Mover", "Move"),
                  form(
                    "stage",
                    save,
                    select(
                      "stage",
                      t("Etapa", "Stage"),
                      stages.map((st) => [st.id, stageName(st.name)]),
                      stage.id,
                    ),
                    d.id,
                  ),
                )}${owner && bill ? `<p>${link("/pdf?id=" + d.id, String(bill) + " · PDF")} · ${money(invoiceTotal(d))}</p>` + (d.customFields.payment_status === "paid" ? t("Pagada", "Paid") : form("paid", t("Marcar pagada", "Mark paid"), "", d.id) + (s?.enabled.includes("payment-verification") ? details(t("Comprobante", "Receipt"), form("verify", t("Verificar", "Verify"), newMessage, d.id)) : "")) : ""}</article>`;
              })
              .join(""),
          ),
        )
        .join("")}</div>`
    );
  }
  if (path === "/clients" && !id) {
    const q = v.search?.toLowerCase() ?? "";
    const list = contacts
      .filter((c) => [c.firstName, c.lastName, c.phone, c.email, c.company].join(" ").toLowerCase().includes(q))
      .map((c) => `<article>${card(c.id)}<p>${esc(c.company)} ${esc(c.email)} ${esc(c.phone)}</p>${openChat(c.id)}</article>`)
      .join("");
    return (
      header +
      `<div class="row">${link("/export", t("Exportar CSV", "Export CSV"))}</div>` +
      details(
        t("Nuevo contacto", "New contact"),
        form(
          "create",
          save,
          field("text", t("Nombre", "Name")) +
            field("email", "Email", "email", "", false) +
            phone +
            field("company", t("Empresa", "Company"), "text", "", false) +
            assignee,
        ),
      ) +
      (owner
        ? details(
            t("Importar CSV o Excel", "Import CSV or Excel"),
            form("import", t("Importar", "Import"), assignee + field("file", "Name · Email · Phone · Company", "file")),
          )
        : "") +
      form(
        "search",
        t("Buscar", "Search"),
        field("q", t("Nombre, correo o teléfono", "Name, email or phone"), "search", v.search, false),
      ) +
      `<div class="grid">${list}</div>`
    );
  }
  if (path === "/clients") {
    const c = await crm.getContact(id);
    const notes = await crm.listNotes({ type: "contact", id });
    const leads = await crm.listLeads({ contactId: id });
    for (const l of leads) notes.push(...(await crm.listNotes({ type: "lead", id: l.id })));
    return (
      header +
      section(
        c.firstName,
        `<p>${esc(c.email)} · ${esc(c.phone)} · ${esc(c.company)}</p><div class="row">${openChat(id)}${["deals", "tasks", "calendar"].map((k) => link("/" + k + "?id=" + id, menu["/" + k]!)).join("")}</div>` +
          (owner
            ? details(
                t("Reasignar ficha completa", "Reassign entire record"),
                form(
                  "assign",
                  save,
                  select(
                    "owner",
                    t("Responsable", "Owner"),
                    users.map((u) => [u.id, u.name]),
                    c.ownerId,
                  ),
                  id,
                ),
              )
            : "") +
          leads
            .map((l) =>
              l.customFields.panel_follow === "cancel"
                ? t("Seguimiento cancelado", "Follow-up cancelled")
                : details(
                    t("Seguimiento", "Follow-up"),
                    form(
                      "follow",
                      save,
                      select("mode", t("Acción", "Action"), [
                        l.customFields.panel_follow ? ["resume", t("Reanudar", "Resume")] : ["pause", t("Pausar", "Pause")],
                        ["cancel", t("Cancelar", "Cancel")],
                      ]),
                      l.id,
                    ),
                  ),
            )
            .join("") +
          (s?.enabled.includes("conversation-summaries")
            ? details(
                t("Resumir conversación", "Summarize conversation"),
                form("summary", t("Resumir", "Summarize"), newMessage, id),
              )
            : "") +
          (s?.enabled.includes("ai-lead-agent") ? form("qualify", t("Calificar", "Qualify"), "", id) : ""),
      ) +
      section(
        t("Notas", "Notes"),
        notes.map((n) => `<p>${esc(n.body)}</p>`).join("") + form("note", save, area("text", t("Nota", "Note")), id),
      )
    );
  }
  const chats = contacts
    .map(
      (c) =>
        `<article>${link("/inbox?id=" + c.id, c.firstName)}<p>${esc(rows.findLast((r) => r.contact === c.id)?.body)}</p></article>`,
    )
    .join("");
  if (path === "/inbox" && !id)
    return (
      header +
      (owner
        ? details(
            t("Simular correo entrante", "Simulate incoming email"),
            form("incoming", t("Recibir", "Receive"), name + email + newMessage),
          )
        : "") +
      (s?.enabled.includes("whatsapp-ai-bot")
        ? details(
            "WhatsApp · 555-01XX",
            form("whatsapp", t("Recibir", "Receive"), name + field("phone", "Phone", "tel", "+15125550110") + newMessage),
          )
        : "") +
      section(t("Bandeja", "Inbox"), chats)
    );
  if (path === "/inbox") {
    const c = await crm.getContact(id),
      thread = rows.filter((r) => r.contact === id);
    const draft = String(c.customFields.draft ?? ""),
      human = !!c.customFields.human;
    const version = hidden("version", thread.at(-1)?.seq ?? "");
    return (
      header +
      section(
        c.firstName,
        card(id) +
          thread
            .map(
              (m) =>
                `<article class="${m.direction === "out" ? "out" : ""}"><small>${esc(m.stamp)} UTC · ${m.direction === "out" ? t("Equipo", "Team") : t("Cliente", "Customer")}</small><p>${esc(m.body)}</p></article>`,
            )
            .join(""),
      ) +
      (c.doNotContact
        ? t("Baja · envíos bloqueados", "Opted out · delivery blocked")
        : used >= 500
          ? t("Límite mensual alcanzado", "Monthly limit reached")
          : section(
              t("Responder", "Reply"),
              form(
                "control",
                human ? t("Reactivar automatización", "Resume automation") : t("Tomar control", "Take over"),
                hidden("mode", human ? "auto" : "human"),
                id,
              ) +
                (draft && !human
                  ? form(
                      "reply",
                      t("Aprobar y enviar", "Approve and send"),
                      version + hidden("mode", "approve") + area("text", t("Propuesta editable", "Editable proposal"), draft),
                      id,
                    )
                  : "") +
                form(
                  "reply",
                  t("Enviar y tomar control", "Send and take over"),
                  version + hidden("mode", "human") + newMessage,
                  id,
                ),
            ))
    );
  }
  const pending = contacts.filter((c) => c.customFields.pending);
  const stats = `<div class="grid metrics">${section(menu["/clients"]!, String(contacts.length))}${section(t("Tratos abiertos", "Open deals"), String(deals.filter((d) => !d.closedAt).length))}${section(t("Tareas pendientes", "Open tasks"), String(tasks.filter((x) => x.status === "open").length))}</div>`;
  if (path === "/reports") {
    const report = s?.enabled.includes("weekly-report")
      ? await engine(crm, tx, p.name, { ...s, language: en ? "en" : "es" }, async (w) => w.modules.weeklyReport!.build())
      : undefined;
    const week = Date.now() - 7 * 86400000;
    const won = deals.filter((d) => d.stageId === "Won" && Date.parse(d.closedAt ?? "") >= week);
    return (
      header +
      stats +
      (report
        ? section(
            t("Reporte semanal · días completos", "Weekly report · complete days"),
            report.summary.lines.map((line) => `<p>${esc(line)}</p>`).join(""),
          )
        : "") +
      section(
        t("Últimos siete días", "Last seven days"),
        `<p>${menu["/clients"]} · ${contacts.filter((c) => Date.parse(c.createdAt) >= week).length}</p><p>${stageName("Won")} · ${won.length} · ${money(won.reduce((sum, d) => sum + Math.round(d.amount * 100), 0) / 100)}</p>`,
      ) +
      section(
        t("Por etapa", "By stage"),
        stages.map((st) => `<p>${esc(stageName(st.name))} · ${deals.filter((d) => d.stageId === st.id).length}</p>`).join(""),
      )
    );
  }
  return (
    header +
    stats +
    `<div class="grid">${section(t("Esperan respuesta", "Waiting for a reply"), pending.map((c) => `<article>${link("/inbox?id=" + c.id, c.firstName)}<p>${esc(rows.findLast((r) => r.contact === c.id)?.body)}</p></article>`).join(""))}${section(menu["/tasks"]!, taskRows)}</div>` +
    section(menu["/calendar"]!, calendar)
  );
}
