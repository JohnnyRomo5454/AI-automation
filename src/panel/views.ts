import { parseConfig as reportConfig, summaryLines } from "../../modulos/weekly-report/src/index.ts";
import { moduleConfig } from "../client/config.ts";
import { MODULE_NAMES } from "../client/index.ts";
import { cents, formatMoney, invoiceTotal, type Deal, type Lead, type Task } from "../core/index.ts";
import { readState } from "../../modulos/follow-up/src/index.ts";
import { Desk, requestKey, stages } from "./service.ts";
import { esc, type View } from "./server.ts";

export class Dashboard extends Desk {
  render(view: View) {
    return this.serial(() => this.page(view));
  }
  async page({ url, role, en, search }: View) {
    const t = (es: string, english: string) => (en ? english : es);
    const owner = role === "owner",
      path = url.pathname,
      id = url.searchParams.get("id") ?? "";
    const menu: Record<string, string> = {
      "/": t("Hoy", "Today"),
      "/clients": t("Clientes", "Clients"),
      "/inbox": t("Bandeja", "Inbox"),
      "/follow": t("Seguimientos", "Follow-ups"),
    };
    if (owner) {
      Object.assign(menu, {
        "/billing": t("Facturas y cobros", "Billing"),
        "/week": t("Resumen semanal", "Weekly report"),
        "/settings": t("Ajustes", "Settings"),
      });
      if (this.demo) menu["/test"] = t("Prueba", "Test");
      if (path === "/pdf") {
        const bytes = this.db.prepare("SELECT pdf FROM documents WHERE deal=?").get(id)?.pdf;
        if (!(bytes instanceof Uint8Array)) throw new Error();
        return Buffer.from(bytes);
      }
    }
    if (!Object.hasOwn(menu, path)) throw new Error();
    const link = (to: string, label: string) =>
      `<a ${path === to ? 'aria-current="page"' : ""} href="${esc(to + (en ? (to.includes("?") ? "&" : "?") + "lang=en" : ""))}">${esc(label)}</a>`;
    const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
    const form = (op: string, label: string, fields = "", lead = id) =>
      `<form method="post" autocomplete="off">${hidden("key", requestKey()) + hidden("op", op) + (op === "invoice" ? "" : hidden("id", lead))}${fields}<button>${label}</button></form>`;
    const input = (label: string, name: string, value = "", type = "text") =>
      `<label>${label}<input ${type === "search" ? "" : "required"} name="${name}" type="${type}" value="${esc(value)}"></label>`;
    const area = (label: string, body = "", name = "text") =>
      `<label>${label}<textarea required rows="5" maxlength="2000" name="${name}">${esc(body)}</textarea></label>`;
    const section = (title: string, body: string) =>
      `<section><h2>${title}</h2>${body || t("Sin registros", "No records")}</section>`;
    const header = `<nav>${Object.entries(menu)
      .map(([to, label]) => link(to, label))
      .join(
        "",
      )}</nav>${this.options.client.testMode ? t("Modo de prueba · Sin envíos", "Test mode · Delivery disabled") : ""}<h1>${menu[path]}</h1>`;
    const leads = await this.crm.listLeads(),
      contacts = await this.crm.listContacts(),
      deals = owner ? await this.crm.listDeals() : [],
      tasks = await this.crm.listTasks();
    const contact = (l: Lead) => contacts.find((c) => c.id === l.contactId)!;
    const full = (l: Lead) => [contact(l).firstName, contact(l).lastName].filter(Boolean).join(" ");
    const row = (l: Lead) =>
      `<article>${link("/clients?id=" + l.id, full(l))}<p>${esc(this.messages(l.contactId).at(-1)?.body.slice(0, 110) ?? l.message)}</p>${link("/inbox?id=" + l.id, t("Conversación", "Conversation"))}</article>`;
    const task = (item: Task) =>
      `<article>${esc(item.title)}<p>${esc(item.description)}</p>${item.target?.type === "lead" ? link("/clients?id=" + item.target.id, t("Ver ficha", "Details")) : ""}${item.status === "open" ? form("done", t("Completar", "Complete"), hidden("task", item.id)) : "✓"}</article>`;
    const stage = (l: Lead["status"]) =>
      ({
        new: t("Nuevo", "New"),
        contacted: t("Contactado", "Contacted"),
        qualified: t("Calificado", "Qualified"),
        converted: t("Ganado", "Won"),
        unqualified: t("Descartado", "Closed"),
      })[l];
    const select = `<label>${t("Cliente", "Client")}<select name="id" required>${leads.map((l) => `<option value="${l.id}" ${id === l.id ? "selected" : ""}>${esc(full(l))}</option>`).join("")}</select></label>`;
    const money = (n: number) => esc(formatMoney(n / 100, "USD", en ? "en" : "es"));
    const paid = (d: Deal) => d.customFields.payment_status === "paid";
    const late = (d: Deal) => !paid(d) && Date.parse(String(d.customFields.invoice_due_at)) < Date.now();
    const bills = deals.filter((d) => d.customFields.invoice_number);
    const bill = (d: Deal) =>
      `<article><small>${paid(d) ? t("Pagada", "Paid") : late(d) ? t("Vencida", "Overdue") : t("Pendiente", "Pending")}</small><h2>${esc(d.customFields.invoice_number)} · ${money(cents(invoiceTotal(d)))}</h2>${esc(contacts.find((c) => c.id === d.contactId)?.firstName)} · ${esc(d.title)}<p>${t("Vence", "Due")} ${esc(String(d.customFields.invoice_due_at).slice(0, 10))}</p><div class="row">${link("/pdf?id=" + d.id, "PDF")}${paid(d) ? "" : form("paid", t("Marcar pagada", "Mark paid"), hidden("deal", d.id))}</div></article>`;
    const pending = leads.filter((l) => l.customFields.panel_waiting);
    if (path === "/") {
      const work = tasks.filter((a) => a.status === "open" && (owner || (a.target && a.target.type !== "deal")));
      const uncertain = leads.filter((l) => this.messages(l.contactId).some((m) => m.state === "uncertain"));
      return (
        header +
        `<div class="grid">${section(t("Esperan respuesta", "Waiting for a reply") + " · " + pending.length, pending.map(row).join(""))}${section(t("Necesitan atención", "Needs attention") + " · " + (work.length + uncertain.length + bills.filter(late).length), uncertain.map((l) => t("Verificar envío", "Check delivery") + row(l)).join("") + work.map(task).join("") + (owner ? bills.filter(late).map(bill).join("") : ""))}</div>`
      );
    }
    if (path === "/test") {
      return (
        header +
        section(
          t("Escribe como cliente", "Write as a customer"),
          `<p>${t("Aprueba la propuesta en Bandeja. Adelanta el seguimiento y abre la ficha para agendar. Crea la factura, márcala pagada y consulta el resumen.", "Approve the draft in Inbox. Advance the follow-up, then open the client to book. Create an invoice, mark it paid and check the report.")}</p>` +
            form(
              "simulate",
              t("Enviar mensaje", "Send message"),
              input(t("Nombre", "Name"), "name", "Sara Luna") +
                input("Email", "email", "sara" + String(contacts.length) + "@olivo.test", "email") +
                area(t("Mensaje", "Message"), t("Quiero agendar una visita.", "I would like to book a visit.")),
            ),
        ) +
        leads.map(row).join("")
      );
    }
    if (path === "/settings") {
      const s = this.settings;
      const labels = [
        "Captura de clientes",
        "Propuestas de respuesta",
        "Seguimientos",
        "Citas",
        "Resumen semanal",
        "Verificación de pagos",
        "Facturación",
        "Cobros",
        "Horas del equipo",
        "Calificación con IA",
        "Bot de WhatsApp",
        "Limpieza de contactos",
        "Reactivación",
        "Reseñas de Google",
        "Resúmenes de conversaciones",
      ];
      return (
        header +
        form(
          "settings",
          t("Guardar cambios", "Save changes"),
          section(
            t("Horario", "Hours") + " · " + esc(this.options.client.businessHours.timezone),
            input(
              t("Días abiertos (0 domingo, 6 sábado)", "Open days (0 Sunday, 6 Saturday)"),
              "weekdays",
              s.weekdays.join(","),
            ) +
              input(t("Desde", "From"), "start", s.start) +
              input(t("Hasta", "Until"), "end", s.end),
          ) +
            section(
              t("Seguimientos", "Follow-ups"),
              input(t("Días separados por comas", "Days separated by commas"), "days", s.days.join(",")) +
                area("Español", s.es, "es") +
                area("English", s.en, "en"),
            ) +
            section(
              t("Módulos", "Modules"),
              `<div class="grid">${MODULE_NAMES.map((n, i) => `<label><input type="checkbox" name="${n}" ${this.on(n) ? "checked" : ""}>${en ? n.replaceAll("-", " ") : labels[i]}</label>`).join("")}</div>`,
            ),
        )
      );
    }
    if (path === "/week") {
      if (!this.on("weekly-report")) return header + t("Módulo apagado", "Module off");
      const report = await this.wired.modules.weeklyReport!.build();
      const from = Date.now() - 7 * 86400000;
      const recent = (v: unknown) => typeof v === "string" && Date.parse(v) >= from;
      const issued = bills.filter((d) => recent(d.createdAt)),
        received = bills.filter((d) => paid(d) && recent(d.customFields.paid_at));
      const total = (items: Deal[]) => money(items.reduce((n, d) => n + cents(invoiceTotal(d)), 0));
      return (
        header +
        `<small>${t("Últimos 7 días", "Last 7 days")}</small><div class="grid">${section(t("Clientes nuevos", "New clients"), String(contacts.filter((c) => recent(c.createdAt)).length))}${section(t("Citas creadas", "Bookings"), String((await this.crm.listAppointments()).filter((a) => recent(a.createdAt)).length))}${section(t("Facturado", "Invoiced"), total(issued))}${section(t("Cobrado", "Collected"), total(received))}</div>` +
        section(
          t("Última semana completa", "Last seven full days"),
          esc(
            summaryLines(
              report.metrics,
              reportConfig({ ...moduleConfig(this.options.client, "weekly-report"), language: en ? "en" : "es" }),
            ).join(" "),
          ),
        ) +
        received.map(bill).join("")
      );
    }
    if (path === "/billing") {
      return (
        header +
        (this.on("deal-to-invoice")
          ? section(
              t("Nueva factura", "New invoice"),
              leads.length
                ? form(
                    "invoice",
                    t("Crear factura", "Create invoice"),
                    select +
                      input(t("Concepto", "Description"), "text") +
                      input(t("Importe USD", "Amount USD"), "amount") +
                      input(
                        t("Vencimiento", "Due date"),
                        "due",
                        new Date(Date.now() + 1209600000).toISOString().slice(0, 10),
                        "date",
                      ),
                  )
                : t("Primero registra un cliente", "Add a client first"),
            )
          : "") +
        section(t("Vencidas", "Overdue"), bills.filter(late).map(bill).join("")) +
        bills
          .filter((d) => !late(d))
          .reverse()
          .map(bill)
          .join("")
      );
    }
    if (path === "/follow")
      return (
        header +
        (leads
          .map((l) => {
            const flag = l.customFields.panel_follow,
              state = readState(l);
            const off =
              !this.on("follow-up") ||
              contact(l).doNotContact ||
              l.customFields.panel_human ||
              l.customFields.panel_waiting ||
              state.stopped ||
              flag === "cancel" ||
              !["new", "contacted"].includes(l.status);
            return section(
              esc(full(l)),
              `<p>${off ? t("Detenido", "Stopped") : flag ? t("En pausa", "Paused") : t("Activo", "Active")} · ${state.step} / ${this.settings.days.length} · ${t("Días", "Days")} ${this.settings.days.join(", ")}</p><div class="row">${link("/clients?id=" + l.id, t("Ficha", "Details"))}${flag === "cancel" ? "" : form(flag ? "resume" : "pause", flag ? t("Reanudar", "Resume") : t("Pausar", "Pause"), "", l.id) + form("cancel", t("Cancelar", "Cancel"), "", l.id)}</div>`,
            );
          })
          .join("") || t("Sin seguimientos", "No follow-ups"))
      );
    if (!id && path === "/clients") {
      const q = search ?? "";
      return (
        header +
        `<form method="post" autocomplete="off">${hidden("op", "search")}${input(t("Nombre, teléfono o correo", "Name, phone or email"), "q", q, "search")}<button>${t("Buscar", "Search")}</button></form><details><summary>${t("Nuevo cliente", "New client")}</summary>${form("create", t("Crear cliente", "Add client"), input(t("Nombre", "Name"), "name") + input("Email", "email", "", "email"))}</details><div class="board">${stages
          .map((s) =>
            section(
              stage(s),
              leads
                .filter(
                  (l) =>
                    l.status === s &&
                    [full(l), contact(l).email, contact(l).phone].join(" ").toLowerCase().includes(q.toLowerCase()),
                )
                .map(row)
                .join(""),
            ),
          )
          .join("")}</div>`
      );
    }
    if (!id) return header + (leads.slice().reverse().map(row).join("") || t("Sin mensajes", "No messages"));
    const l = await this.crm.getLead(id),
      c = contact(l),
      messages = this.messages(c.id);
    const draft = l.customFields.panel_draft,
      human = c.customFields.panel_human;
    const thread = section(
      esc(full(l)),
      messages
        .map(
          (m) =>
            `<article class="${m.kind === "out" ? "out" : ""}"><small>${m.kind === "out" ? t("Equipo", "Team") : t("Cliente", "Client")} · ${esc(m.stamp)} UTC</small><p>${esc(m.body)}</p>${m.state === "uncertain" ? t("Verificar entrega", "Check delivery") : ""}</article>`,
        )
        .join(""),
    );
    if (path === "/inbox") {
      const version = hidden("version", String(messages.at(-1)?.id));
      return (
        header +
        link("/clients?id=" + id, t("Abrir ficha", "Open client")) +
        thread +
        (c.doNotContact
          ? section(t("Baja", "Opted out"), t("Envíos bloqueados", "Delivery blocked"))
          : section(
              human ? t("Control humano", "Human control") : t("Revisión", "Review"),
              form(
                human ? "release" : "take",
                human ? t("Devolver al asistente", "Release") : t("Tomar conversación", "Take over"),
              ),
            ) +
            (draft && !human && this.on(l.customFields.panel_channel === "whatsapp" ? "whatsapp-ai-bot" : "instant-reply")
              ? section(
                  l.customFields.panel_writer === "template"
                    ? t("Plantilla de respuesta", "Reply template")
                    : t("Propuesta de IA", "AI draft"),
                  form(
                    "approve",
                    t("Aprobar y enviar", "Approve and send"),
                    version + area(t("Corregir respuesta", "Edit reply"), String(draft)),
                  ),
                )
              : "") +
            section(
              t("Respuesta manual", "Manual reply"),
              form("manual", t("Enviar y tomar control", "Send and take over"), version + area(t("Mensaje", "Message"))),
            ) +
            (this.demo &&
            owner &&
            this.on("follow-up") &&
            !l.customFields.panel_follow &&
            !l.customFields.panel_advanced &&
            !human &&
            !l.customFields.panel_waiting
              ? form("advance", t("Adelantar seguimiento", "Advance follow-up"))
              : ""))
      );
    }
    const related = (target?: { id: string }) =>
      target?.id === id || target?.id === c.id || deals.some((d) => d.contactId === c.id && d.id === target?.id);
    const notes = [
      ...(await this.crm.listNotes({ type: "lead", id })),
      ...(await this.crm.listNotes({ type: "contact", id: c.id })),
    ];
    return (
      header +
      link("/inbox?id=" + id, t("Responder", "Reply")) +
      thread +
      section(
        t("Etapa", "Stage"),
        form(
          "stage",
          t("Actualizar", "Update"),
          `<select name="stage">${stages.map((s) => `<option value="${s}" ${l.status === s ? "selected" : ""}>${stage(s)}</option>`).join("")}</select>`,
        ),
      ) +
      `<div class="grid">${section(t("Notas", "Notes"), notes.map((n) => `<p>${esc(n.body)}</p>`).join("") + form("note", t("Añadir nota", "Add note"), input(t("Nota", "Note"), "text")))}${section(
        t("Tareas", "Tasks"),
        tasks
          .filter((a) => related(a.target))
          .map(task)
          .join("") + form("task", t("Crear tarea", "Add task"), input(t("Tarea", "Task"), "text")),
      )}</div>` +
      section(
        t("Citas", "Appointments"),
        (await this.crm.listAppointments({ contactId: c.id }))
          .map((a) => `<p>${esc(a.title)} · ${esc(a.startsAt)}</p>`)
          .join("") +
          (this.on("appointments")
            ? form(
                "appointment",
                t("Agendar", "Book"),
                input(t("Motivo", "Purpose"), "text") +
                  input(t("Fecha y hora UTC", "Date and time UTC"), "date", "", "datetime-local"),
              )
            : ""),
      ) +
      (owner
        ? section(
            t("Facturas", "Invoices"),
            bills
              .filter((d) => d.contactId === c.id)
              .map(bill)
              .join("") + link("/billing?id=" + id, t("Nueva factura", "New invoice")),
          )
        : "")
    );
  }
}
