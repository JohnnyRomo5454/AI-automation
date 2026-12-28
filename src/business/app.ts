import { esc, type View, type Panel } from "../panel/server.ts";
import type { Business, Brand } from "./database.ts";

export class CompanyPanel implements Panel {
  readonly demo = false;
  get company() {
    return this.brand.name;
  }
  get logo() {
    return this.brand.logo;
  }
  get accent() {
    return this.brand.accent;
  }
  constructor(
    readonly app: Business,
    readonly brand: Brand,
  ) {}
  async authenticate(f: URLSearchParams) {
    return this.app.login(f.get("email") ?? "", f.get("password") ?? "", f.get("invite") ?? "");
  }
  async change(v: View, f: URLSearchParams) {
    if (!v.user || v.role !== "owner" || f.get("op") !== "invite") throw new Error();
    const code = await this.app.invite(v.user, f.get("email") ?? "", f.get("name") ?? "");
    v.notify?.(code);
    return "/settings";
  }
  async render(v: View) {
    return this.app.as(v.user ?? "", async (crm, _tx, p) => {
      const t = (es: string, en: string) => (v.en ? en : es);
      if (v.url.pathname === "/settings" && p.role !== "owner") throw new Error();
      return `<h1>${t("Inicio", "Home")} · ${esc(p.name)}</h1><section>${t("Contactos", "Contacts")} · ${(await crm.listContacts()).length}</section>${p.role === "owner" ? team(v) : ""}`;
    });
  }
}
export function team(v: View) {
  const t = (es: string, en: string) => (v.en ? en : es);
  return `<section><h2>${t("Invitar empleado", "Invite employee")}</h2>${v.notice ? `<p>${t("Comparte este código una vez por un canal privado. Caduca en 48 horas.", "Share privately once. Expires in 48 hours.")}</p><code>${esc(v.notice)}</code>` : ""}<form method="post"><input type="hidden" name="op" value="invite"><label>${t("Nombre", "Name")}<input required name="name"></label><label>Email<input required type="email" name="email"></label><button>${t("Invitar", "Invite")}</button></form></section>`;
}
