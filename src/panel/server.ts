import { FieldError } from "../business/fields.ts";
import { randomBytes, createHash, timingSafeEqual, scryptSync } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";

export type Role = "owner" | "staff";
export type View = {
  role: Role;
  en: boolean;
  url: URL;
  file?: File;
  invalid?: URLSearchParams;
  error?: string;
  preview?: string;
  user?: string;
  search?: string;
  notice?: string;
  notify?: (text: string) => void;
};
export interface Panel {
  webhook?(url: URL, headers: IncomingMessage["headers"], body: string): Promise<string>;
  company: string;
  valid?: (id: string, epoch: number) => Promise<boolean>;
  authenticate?: (fields: URLSearchParams) => Promise<{ role: Role; id: string; epoch?: number } | undefined>;
  logo?: string;
  accent?: string;
  demo: boolean;
  render(view: View): Promise<string | Buffer>;
  csv?(user: string): Promise<string>;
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
    !panel.authenticate &&
    (!passwords.owner || Object.values(passwords).some((p) => p.length < 14) || passwords.staff === passwords.owner)
  )
    throw new Error("Use distinct passwords of at least 14 characters");
  const salt = randomBytes(32);
  const hash = (p: string) => scryptSync(p, salt, 32);
  const hashes = { owner: hash(passwords.owner ?? token()), staff: hash(passwords.staff ?? token()) };
  const sessions = new Map<
    string,
    {
      role: Role;
      expires: number;
      user?: string;
      notice?: string;
      search?: string;
      epoch?: number;
      invalid?: URLSearchParams;
      error?: string;
      preview?: { file: File; owner: string; key: string; until: number };
    }
  >();
  const failures = new Map<string, number[]>();
  function attempt(account: string, ip: string, now: number) {
    for (const [key, list] of failures) if (!list.length || list[list.length - 1]! <= now - 60000) failures.delete(key);
    const name = createHash("sha256").update(account.trim().toLowerCase()).digest("hex");
    const limits: [string, number][] = panel.authenticate
      ? [
          [ip + ":" + name, 5],
          ["account:" + name, 12],
          ["origin:" + ip, 60],
        ]
      : [["legacy", 5]];
    const windows = limits.map(([key, max]) => {
      const times = (failures.get(key) ?? []).filter((time) => time > now - 60000);
      failures.set(key, times);
      return { key, max, times };
    });
    if (windows.some((w) => w.times.length >= w.max)) return;
    for (const w of windows) w.times.push(now);
    return () => {
      for (const { key } of windows) {
        const list = failures.get(key);
        if (list?.includes(now)) list.splice(list.indexOf(now), 1);
      }
    };
  }
  const cookie = (id: string, age: number) =>
    `sid=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure ? "; Secure" : ""}`;
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("cache-control", "no-store");
    res.setHeader("referrer-policy", "same-origin");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader(
      "content-security-policy",
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    const stop = (n: number) => {
      res.writeHead(n);
      res.end(
        n === 429
          ? "Demasiados intentos. Espera un minuto. / Too many attempts. Wait one minute."
          : n === 401
            ? "Revisa el correo, contraseña y código o vuelve a entrar. / Check email, password and code or sign in again."
            : "Acceso denegado o solicitud inválida / Access denied or invalid request (" + n + ")",
      );
    };
    if (req.headers.host !== base.host) return stop(403);
    const url = new URL(req.url ?? "/", base);
    if (url.origin !== base.origin) return stop(403);
    if (url.pathname.startsWith("/hooks/")) {
      if (!panel.webhook || !["GET", "POST"].includes(req.method ?? "")) return stop(404);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk) || (size += chunk.length) > 1000000) return stop(413);
        chunks.push(chunk);
      }
      if (req.method === "GET" ? size > 0 : !size) return stop(400);
      try {
        const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
        const result = await panel.webhook(url, req.headers, raw);
        res.writeHead(200, { "Content-Type": "text/plain" });
        return res.end(result);
      } catch {
        return stop(403);
      }
    }
    const en = url.searchParams.get("lang") === "en";
    const t = (es: string, english: string) => (en ? english : es);
    const id = /(?:^|; *)sid=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const now = Date.now();
    for (const [key, s] of sessions) if (s.expires <= now) sessions.delete(key);
    const session = sessions.get(id);
    if (session?.user && panel.valid && !(await panel.valid(session.user, session.epoch ?? 0))) {
      sessions.delete(id);
      return stop(401);
    }
    function redirect(path = "/") {
      const target = new URL(path, base);
      if (target.origin !== base.origin || target.pathname.startsWith("//")) return stop(400);
      if (en) target.searchParams.set("lang", "en");
      res.writeHead(303, { location: target.pathname + target.search });
      res.end();
    }
    if (req.method === "POST") {
      const type = req.headers["content-type"] ?? "";
      const upload =
        type.startsWith("multipart/form-data;") &&
        url.pathname === "/clients" &&
        session?.role === "owner" &&
        typeof panel.csv === "function";
      if (req.headers.origin !== base.origin || (!upload && type !== "application/x-www-form-urlencoded")) return stop(403);
      let length = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req as AsyncIterable<Buffer>) {
        length += chunk.length;
        if (length > (upload ? 2100000 : panel.csv ? 200000 : 64000)) return stop(413);
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      const fields = new URLSearchParams(upload ? "" : raw.toString("utf8"));
      let file: File | undefined;
      if (upload) {
        const data = await new Response(raw, { headers: { "content-type": type } }).formData();
        const item = data.get("file");
        if (!item || typeof item === "string") return stop(400);
        file = item;
        for (const key of ["key", "owner"]) {
          const value = data.get(key);
          if (typeof value === "string") fields.set(key, value);
        }
        fields.set("op", "preview");
      }
      if (url.pathname === "/login") {
        const ip =
          secure && req.socket.remoteAddress === "127.0.0.1" && typeof req.headers["x-real-ip"] === "string"
            ? req.headers["x-real-ip"]
            : (req.socket.remoteAddress ?? "local");
        const success = attempt(fields.get("email") ?? "", ip, Date.now());
        if (!success) return stop(429);
        const role = fields.get("role") === "staff" ? "staff" : "owner";

        const identity: { role: Role; id: string; epoch?: number } | undefined = panel.authenticate
          ? await panel.authenticate(fields)
          : panel.demo || timingSafeEqual(hashes[role], hash(fields.get("password") ?? ""))
            ? { role, id: role }
            : undefined;
        if (!identity) return stop(401);
        success();
        sessions.delete(id);
        const key = token();
        sessions.set(key, { role: identity.role, user: identity.id, epoch: identity.epoch, expires: now + 3600000 });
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
      const op = fields.get("op");
      if (op === "import" && panel.csv) {
        const saved = session.preview;
        if (!saved || saved.key !== fields.get("preview") || saved.until < Date.now()) return stop(400);
        file = saved.file;
        fields.set("owner", saved.owner);
      }
      try {
        let notice: string | undefined;
        const target = await panel.change(
          {
            role: session.role,
            file,
            user: session.user,
            notify: (text) => {
              notice = text;
            },
            en,
            url,
          },
          fields,
        );
        if (op === "preview" && file)
          session.preview = { file, key: token(), owner: fields.get("owner") ?? "", until: Date.now() + 300000 };
        else session.preview = undefined;
        session.notice = notice;
        if (op === "password") {
          sessions.delete(id);
          res.setHeader("set-cookie", cookie("", 0));
        }
        return redirect(target);
      } catch (error) {
        if (!panel.csv) return stop(400);
        for (const key of ["current", "next", "password", "invite"]) fields.delete(key);
        session.invalid = fields;
        const hints: Record<string, string> = {
          create: t(
            "Revisa el nombre, teléfono y correo. Comprueba si ya existe la ficha.",
            "Check the name, phone, email and existing contacts.",
          ),
          edit: t(
            "Comprueba los datos y que el correo y teléfono sean únicos.",
            "Check fields and ensure unique email and phone.",
          ),
          settings: t(
            "Revisa la zona horaria, las horas, los días y las opciones de los módulos.",
            "Check time zone, hours, follow-up days and module options.",
          ),
          invite: t("Revisa el correo o recupera el acceso del miembro existente.", "Check email or reset the existing member."),
          reply: t(
            "Actualiza la conversación y revisa la baja y el límite mensual antes de reenviar.",
            "Refresh the thread and check consent and monthly quota before resending.",
          ),
          preview: t(
            "Comprueba el archivo XLSX o CSV, encabezados y máximo de 1000 filas y 2 MB.",
            "Check XLSX or CSV headers and limits of 1000 rows and 2 MB.",
          ),
        };
        session.error =
          error instanceof FieldError
            ? t(error.es, error.en)
            : (hints[op ?? ""] ??
              t(
                "Revisa los campos obligatorios y que la ficha siga disponible.",
                "Check required fields and whether this record is still available.",
              ));
        return redirect(url.pathname + url.search);
      }
    }
    if (req.method !== "GET") return stop(405);
    if (!session && url.pathname !== "/") return stop(401);
    if (url.pathname === "/export" && panel.csv && session?.user) {
      const csv = await panel.csv(session.user);
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": "attachment; filename=contacts.csv",
      });
      res.end(csv);
      return;
    }
    const suffix = en ? "?lang=en" : "";
    const language = new URL(url);
    language.searchParams.set("lang", en ? "es" : "en");
    const notice = session?.notice;
    const invalid = session?.invalid,
      error = session?.error;
    if (session) {
      session.notice = undefined;
      session.invalid = undefined;
      session.error = undefined;
      if (session.preview && session.preview.until < now) session.preview = undefined;
    }
    const content = session
      ? await panel.render({
          role: session.role,
          en,
          url,
          user: session.user,
          notice,
          invalid,
          error,
          preview: session.preview?.key,
          search: session.search,
        })
      : `<section class="login"><h1>${t("Iniciar sesión", "Sign in")}</h1><form method="post" autocomplete="off" action="/login${suffix}">${panel.authenticate ? `<label>Email<input type="email" name="email" autocomplete="username" required></label><label>${t("Código de invitación o recuperación", "Invitation or recovery code")}<input name="invite" type="password" autocomplete="off"></label>` : `<label>${t("Perfil", "Role")}<select name="role"><option value="owner">${t("Dueño", "Owner")}</option><option value="staff">${t("Empleado", "Staff")}</option></select></label>`}${panel.demo ? "" : `<label>${t("Contraseña", "Password")}<input required name="password" type="password" autocomplete="current-password"></label>`}<button>${t("Entrar", "Sign in")}</button></form>${panel.authenticate ? `<p>${t("¿Olvidaste tu contraseña? Pide un código de recuperación al dueño o al administrador de instalación.", "Forgot your password? Ask the owner or system operator for a recovery code.")}</p>` : ""}</section>`;
    if (Buffer.isBuffer(content)) {
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end(content);
      return;
    }
    const accent = panel.accent && /^#[a-f0-9]{6}$/i.test(panel.accent) ? panel.accent : "#146258";
    const logo = panel.logo ? `<img width="42" height="42" style="object-fit:contain" src="${esc(panel.logo)}" alt="">` : "◩";
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      `<!doctype html><html lang="${en ? "en" : "es"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Panel</title><style>${css} header{border-top:4px solid ${accent}} nav a[aria-current],button:not(.quiet){background:color-mix(in srgb,${accent},black 36%)} </style><header>${logo}<strong>${session || panel.demo || panel.authenticate ? esc(panel.company) : "Panel"}</strong>${panel.demo ? "<small>DEMO</small>" : ""}<a href="${esc(language.pathname + language.search)}">${en ? "Español" : "English"}</a>${session ? `<form method="post" action="/logout${suffix}"><button class="quiet">${t("Salir", "Sign out")}</button></form>` : ""}</header><main>${content}</main></html>`,
    );
  }
  return createServer((req, res) => {
    void handle(req, res).catch(() => {
      res.writeHead(403);
      res.end("No disponible / Unavailable");
    });
  });
}
