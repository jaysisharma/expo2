// Cloudflare Turnstile check for the public booking and registration forms.
// Off until TURNSTILE_SECRET_KEY is set, so the forms keep working before keys exist.
// A bad or missing token is rejected; if Cloudflare itself can't be reached we let the
// request through (the firewall rate limit still applies) rather than block every booking.
import "server-only";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const TURNSTILE_ERROR = "Please complete the security check and try again.";

export function turnstileEnabled() {
  return Boolean(process.env.TURNSTILE_SECRET_KEY);
}

export async function verifyTurnstile(token: unknown, ip?: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (typeof token !== "string" || !token || token.length > 2048) return false;

  const form = new URLSearchParams({ secret, response: token });
  if (ip && ip !== "unknown") form.set("remoteip", ip);

  let res: Response;
  try {
    res = await fetch(VERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(5000) });
  } catch (err) {
    console.error("[turnstile] siteverify unreachable, allowing request:", err);
    return true;
  }
  if (!res.ok) {
    console.error("[turnstile] siteverify returned", res.status, "allowing request");
    return true;
  }
  const data = (await res.json().catch(() => null)) as { success?: boolean; "error-codes"?: string[] } | null;
  if (!data) return true;
  if (!data.success) console.warn("[turnstile] rejected:", data["error-codes"]);
  return data.success === true;
}
