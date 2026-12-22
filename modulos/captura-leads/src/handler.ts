import { silentLogger, type Logger } from "../../../src/core/utils/index.js";
import type { LeadCapture } from "./capture.js";
import type { CaptureConfig } from "./config.js";
import { isValidSignature, leadgenIds, type FacebookLeadSource } from "./facebook.js";
import { parseFacebookLead, parseWebForm } from "./inbound.js";

export interface HttpRequest {
  method: string;
  path: string;
  query?: Record<string, string | undefined>;
  /** Lowercase names. */
  headers?: Record<string, string | undefined>;
  rawBody?: string;
}
export interface HttpResponse { status: number; body: unknown }

export interface HandlerDeps {
  capture: LeadCapture;
  config: CaptureConfig;
  facebook?: { source: FacebookLeadSource; appSecret: string; verifyToken: string };
  logger?: Logger;
}

/**
 * Web entry point, independent from any framework: works behind node:http,
 * Express or a serverless function.
 *
 *   POST /leads/web           web form (JSON)
 *   GET  /webhooks/facebook   subscription check
 *   POST /webhooks/facebook   new Facebook leads
 */
export function createHandler(deps: HandlerDeps): (request: HttpRequest) => Promise<HttpResponse> {
  const log = (deps.logger ?? silentLogger).child("http");
  return async (request) => {
    try {
      const route = `${request.method} ${request.path}`;
      if (route === "POST /leads/web") return await webForm(request, deps);
      if (route === "GET /webhooks/facebook") return verifyFacebook(request, deps);
      if (route === "POST /webhooks/facebook") return await facebook(request, deps, log);
      return { status: 404, body: { error: "Not found" } };
    } catch (error) {
      // An error status makes the sender try again. Duplicates are already handled.
      log.error("Request failed", { path: request.path, error });
      return { status: 500, body: { error: "Could not process the request" } };
    }
  };
}

async function webForm(request: HttpRequest, { capture, config }: HandlerDeps): Promise<HttpResponse> {
  const body = parseJson(request.rawBody);
  const parsed = parseWebForm(body, config);
  if (!parsed.ok) {
    // Bots get the same answer as people, so they learn nothing.
    if (parsed.reason === "spam") return { status: 200, body: { ok: true } };
    return { status: 422, body: { error: parsed.detail } };
  }
  await capture.capture(parsed.lead);
  return { status: 200, body: { ok: true } };
}

function verifyFacebook({ query = {} }: HttpRequest, { facebook: settings }: HandlerDeps): HttpResponse {
  const valid = settings && query["hub.mode"] === "subscribe" && query["hub.verify_token"] === settings.verifyToken;
  return valid ? { status: 200, body: query["hub.challenge"] } : { status: 403, body: { error: "Forbidden" } };
}

async function facebook(request: HttpRequest, deps: HandlerDeps, log: Logger): Promise<HttpResponse> {
  const { facebook: settings, capture, config } = deps;
  const rawBody = request.rawBody ?? "";
  if (!settings || !isValidSignature(rawBody, request.headers?.["x-hub-signature-256"], settings.appSecret)) {
    return { status: 403, body: { error: "Forbidden" } };
  }
  const results = await Promise.allSettled(
    leadgenIds(parseJson(rawBody)).map(async (id) => {
      const parsed = parseFacebookLead(await settings.source.getLead(id), config);
      if (parsed.ok) await capture.capture(parsed.lead);
      else log.warn("Facebook lead skipped", { leadgenId: id, detail: parsed.detail });
    }),
  );
  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length > 0) throw new AggregateError(failed.map((r) => r.reason as unknown), "Some Facebook leads failed");
  return { status: 200, body: { ok: true } };
}

function parseJson(raw: string | undefined): unknown {
  try {
    return JSON.parse(raw ?? "") as unknown;
  } catch {
    return undefined;
  }
}
