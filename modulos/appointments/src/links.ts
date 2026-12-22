/**
 * Booking webhooks are public URLs: a forged one must not turn your reminders into a link to anywhere.
 * Only https links to the hosts you allow are repeated.
 */
export function safeLink(value: string | undefined, hosts: readonly string[]): string | undefined {
  if (!value || value.length > 500 || /\s/.test(value)) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  const allowed = hosts.some((item) => host === item.toLowerCase() || host.endsWith(`.${item.toLowerCase()}`));
  return url.protocol === "https:" && !url.username && !url.password && allowed ? url.href : undefined;
}
