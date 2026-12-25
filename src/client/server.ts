/** The door for webhooks: forms, WhatsApp, calendars and the CRM. Nothing runs without a valid token or signature. */
import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { ZodError } from "zod";
import { createLogger, CrmNotFoundError, CrmValidationError, type Logger } from "../core/index.ts";

export interface HookRequest {
  method: string;
  query: URLSearchParams;
  /** The body exactly as it arrived: signatures are computed over it. */
  rawBody: string;
  header: (name: string) => string | undefined;
  /** Throws `BadRequest` when it is not JSON. */
  json: () => unknown;
}

export interface HookAnswer {
  status: number;
  /** Text goes as it is, anything else as JSON. */
  body?: unknown;
}

export interface Hook {
  method: "GET" | "POST";
  path: string;
  /** What it is for, shown by `npm run client -- check`. */
  about: string;
  /** "token": the caller sends HOOK_TOKEN. A function: the provider signs, or proves in another way, that it is itself. */
  auth: "token" | ((request: HookRequest) => boolean);
  run: (request: HookRequest) => Promise<HookAnswer>;
}

export class BadRequest extends Error {}

export const ok = (body: unknown = { ok: true }): HookAnswer => ({ status: 200, body });

export function sameSecret(given: string | undefined, expected: string): boolean {
  if (given === undefined || expected === "") return false;
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

const tokenOf = (request: HookRequest): string | undefined =>
  request.header("x-hook-token") ?? /^Bearer (.+)$/i.exec(request.header("authorization") ?? "")?.[1];

export interface ServerOptions {
  hooks: readonly Hook[];
  /** HOOK_TOKEN. */
  token: string;
  logger?: Logger;
  /** Default 12 MB: a picture of a receipt has to fit. */
  maxBytes?: number;
}

/** A signature is computed over the whole body, so a stranger can make us read this much. Providers send far less. */
const MAX_SIGNED_BYTES = 1024 * 1024;

class TooLarge extends Error {}

async function readBody(request: IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) throw new TooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Says what is wrong with the request, and nothing about what failed inside. */
function answerTo(error: unknown): HookAnswer | undefined {
  if (error instanceof TooLarge) return { status: 413, body: { error: "The body is too large" } };
  if (error instanceof BadRequest) return { status: 400, body: { error: error.message } };
  if (error instanceof ZodError) return { status: 400, body: { error: "Some fields are missing or wrong", fields: error.issues.map(({ path }) => path.join(".")) } };
  if (error instanceof CrmNotFoundError) return { status: 404, body: { error: `There is no ${error.entity} with that id` } };
  if (error instanceof CrmValidationError || (error instanceof Error && error.name === "InvalidPayloadError")) return { status: 400, body: { error: error.message } };
  return undefined;
}

export function createHookServer({ hooks, token, logger = createLogger({ scope: "server" }), maxBytes = 12 * 1024 * 1024 }: ServerOptions): Server {
  const routes = new Map(hooks.map((hook) => [`${hook.method} ${hook.path}`, hook]));
  const paths = new Set(hooks.map((hook) => hook.path));

  const handle = async (incoming: IncomingMessage): Promise<HookAnswer> => {
    const url = new URL(incoming.url ?? "/", "http://localhost");
    const method = incoming.method ?? "GET";
    if (url.pathname === "/health") return ok();
    const hook = routes.get(`${method} ${url.pathname}`);
    if (!hook) return paths.has(url.pathname) ? { status: 405, body: { error: "Method not allowed" } } : { status: 404, body: { error: "Not found" } };

    const header = (name: string): string | undefined => {
      const value = incoming.headers[name.toLowerCase()];
      return Array.isArray(value) ? value[0] : value;
    };
    const early: HookRequest = { method, query: url.searchParams, rawBody: "", header, json: () => undefined };
    // The token is checked before reading the body, so a stranger cannot make us read megabytes.
    if (hook.auth === "token" && !sameSecret(tokenOf(early), token)) return { status: 401, body: { error: "Wrong or missing token" } };
    const rawBody = method === "POST" ? await readBody(incoming, hook.auth === "token" ? maxBytes : Math.min(maxBytes, MAX_SIGNED_BYTES)) : "";
    const request: HookRequest = {
      ...early,
      rawBody,
      json: () => {
        try {
          return JSON.parse(rawBody) as unknown;
        } catch {
          throw new BadRequest("The body is not JSON");
        }
      },
    };
    if (hook.auth !== "token" && !hook.auth(request)) return { status: 401, body: { error: "The signature is not valid" } };
    return hook.run(request);
  };

  const server = createServer((incoming, outgoing) => {
    const started = performance.now();
    void handle(incoming)
      .catch((error: unknown): HookAnswer => {
        const known = answerTo(error);
        if (known) return known;
        logger.error("Webhook failed", { path: incoming.url?.split("?")[0], error });
        // The sender tries again: what was already done is not repeated.
        return { status: 500, body: { error: "It could not be processed. Try again" } };
      })
      .then(({ status, body }) => {
        const text = typeof body === "string" ? body : body === undefined ? "" : JSON.stringify(body);
        outgoing.writeHead(status, { "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...(status === 413 && { connection: "close" }) });
        outgoing.end(text);
        logger.info("Request", { method: incoming.method, path: incoming.url?.split("?")[0], status, ms: Math.round(performance.now() - started) });
      });
  });
  server.requestTimeout = 60_000;
  return server;
}
