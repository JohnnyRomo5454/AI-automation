/**
 * Check these before trusting a webhook. Both need the body exactly as it arrived, before parsing the JSON.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

function matches(expected: string, received: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

const hmac = (secret: string, content: string): string => createHmac("sha256", secret).update(content).digest("hex");

/** Header `X-Cal-Signature-256`. A webhook without a secret is refused. */
export function verifyCalcomSignature(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!secret || !header) return false;
  return matches(hmac(secret, rawBody), header);
}

/** Header `Calendly-Webhook-Signature`: `t=<seconds>,v1=<hex>`. Old deliveries are refused, to stop replays. */
export function verifyCalendlySignature(
  rawBody: string,
  header: string | undefined,
  signingKey: string,
  now: Date = new Date(),
  toleranceSeconds = 180,
): boolean {
  if (!signingKey || !header) return false;
  const parts = new Map(header.split(",").map((part) => part.trim().split("=", 2) as [string, string]));
  const time = parts.get("t");
  const signature = parts.get("v1");
  if (!time || !signature || !/^\d+$/.test(time)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(time)) > toleranceSeconds) return false;
  return matches(hmac(signingKey, `${time}.${rawBody}`), signature);
}
