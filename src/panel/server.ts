import { randomBytes, timingSafeEqual, scryptSync } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";

export type Role = "owner" | "staff";
export type View = { role: Role; en: boolean; url: URL; search?: string };
export interface Panel {
  company: string;
  demo: boolean;
  render(view: View): Promise<string | Buffer>;
  change(view: View, fields: URLSearchParams): Promise<string>;
}
export const esc = (v: string | number | boolean | null | undefined) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const css = readFileSync(new URL("./panel.css", import.meta.url), "utf8");
const token = () => randomBytes(32).toString("hex");

export function panelServer(panel: Panel, origin: string, passwords: Partial<Record<Role, string>> = {}) {
  const base = new URL(origin);
  if (base.origin !== origin) throw new Error("Expected bare origin");
  const secure = base.protocol === "https:";
  if (!secure && base.hostname !== "127.0.0.1") throw new Error("HTTPS required");
  if (
    !panel.demo &&
    (!passwords.owner || Object.values(passwords).some((p) => p.length < 14) || passwords.staff === passwords.owner)
  )
    throw new Error("Use distinct passwords of at least 14 characters");
  const salt = randomBytes(32);
  const hash = (p: string) => scryptSync(p, salt, 32);
  const hashes = { owner: hash(passwords.owner ?? token()), staff: hash(passwords.staff ?? token()) };
  const sessions = new Map<string, { role: Role; expires: number; search?: string }>();
  let failures: number[] = [];
  const cookie = (id: string, age: number) =>
    `sid=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure ? "; Secure" : ""}`;
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("cache-control", "no-store");
    res.setHeader("referrer-policy", "same-origin");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    const stop = (n: number) => {
      res.writeHead(n);
      res.end("Acceso denegado o solicitud inválida / Access denied or invalid request (" + n + ")");
    };
    if (req.headers.host !== base.host) return stop(403);
    const url = new URL(req.url ?? "/", base);
    if (url.origin !== base.origin) return stop(403);
    const en = url.searchParams.get("lang") === "en";
    const t = (es: string, english: string) => (en ? english : es);
    const id = /(?:^|; *)sid=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const now = Date.now();
    for (const [key, s] of sessions) if (s.expires <= now) sessions.delete(key);
    const session = sessions.get(id);
    function redirect(path = "/") {
      const target = new URL(path, base);
      if (target.origin !== base.origin || target.pathname.startsWith("//")) return stop(400);
      if (en) target.searchParams.set("lang", "en");
      res.writeHead(303, { location: target.pathname + target.search });
      res.end();
    }
    if (req.method === "POST") {
      if (req.headers.origin !== base.origin || req.headers["content-type"] !== "application/x-www-form-urlencoded")
        return stop(403);
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req as AsyncIterable<string>) {
        body += chunk;
        if (body.length > 64000) return stop(413);
      }
      const fields = new URLSearchParams(body);
      if (url.pathname === "/login") {
        failures = failures.filter((x) => x > now - 60000);
        if (failures.length >= 5) return stop(429);
        const role = fields.get("role") === "staff" ? "staff" : "owner";
        if (!panel.demo && !timingSafeEqual(hashes[role], hash(fields.get("password") ?? ""))) {
          failures.push(now);
          return stop(401);
        }
        sessions.delete(id);
        const key = token();
        sessions.set(key, { role, expires: now + 3600000 });
        res.setHeader("set-cookie", cookie(key, 3600));
        return redirect();
      }
      if (!session || sessions.get(id) !== session || session.expires <= Date.now()) return stop(401);
      if (url.pathname === "/clients" && fields.get("op") === "search") {
        session.search = fields.get("q")?.slice(0, 200) ?? "";
        return redirect("/clients");
      }
      if (url.pathname === "/logout") {
        sessions.delete(id);
        res.setHeader("set-cookie", cookie("", 0));
        return redirect();
      }
      try {
        return redirect(await panel.change({ role: session.role, en, url }, fields));
      } catch {
        return stop(400);
      }
    }
    if (req.method !== "GET") return stop(405);
    if (!session && url.pathname !== "/") return stop(401);
    const suffix = en ? "?lang=en" : "";
    const language = new URL(url);
    language.searchParams.set("lang", en ? "es" : "en");
    const content = session
      ? await panel.render({ role: session.role, en, url, search: session.search })
      : `<section class="login"><h1>${t("Iniciar sesión", "Sign in")}</h1><form method="post" autocomplete="off" action="/login${suffix}"><label>${t("Perfil", "Role")}<select name="role"><option value="owner">${t("Dueño", "Owner")}</option><option value="staff">${t("Empleado", "Staff")}</option></select></label>${panel.demo ? "" : `<label>${t("Contraseña", "Password")}<input required name="password" type="password" autocomplete="current-password"></label>`}<button>${t("Entrar", "Sign in")}</button></form></section>`;
    if (Buffer.isBuffer(content)) {
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end(content);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      `<!doctype html><html lang="${en ? "en" : "es"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Panel</title><style>${css}</style><header><strong>◩ &nbsp;${session || panel.demo ? esc(panel.company) : "Panel"}</strong>${panel.demo ? "<small>DEMO</small>" : ""}<a href="${esc(language.pathname + language.search)}">${en ? "Español" : "English"}</a>${session ? `<form method="post" action="/logout${suffix}"><button class="quiet">${t("Salir", "Sign out")}</button></form>` : ""}</header><main>${content}</main></html>`,
    );
  }
  return createServer((req, res) => {
    void handle(req, res).catch(() => {
      res.writeHead(403);
      res.end("No disponible / Unavailable");
    });
  });
}
