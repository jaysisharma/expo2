// Simple fixed-window rate limiter for public endpoints.
// In memory, so each serverless instance counts on its own: it stops a single client from
// hammering one instance, not a distributed attack. Pair with Vercel Firewall rate-limit rules.

type Bucket = { count: number; start: number };
const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

export function clientIp(req: Request) {
  return (
    req.headers.get("x-real-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown"
  );
}

/** True when `key` has used more than `limit` hits in the last `windowMs`. Counts this hit. */
export function isRateLimited(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (now - lastSweep > 5 * 60 * 1000) {
    for (const [k, b] of buckets) if (now - b.start > 60 * 60 * 1000) buckets.delete(k);
    lastSweep = now;
  }
  const b = buckets.get(key);
  if (!b || now - b.start > windowMs) {
    buckets.set(key, { count: 1, start: now });
    return false;
  }
  b.count += 1;
  return b.count > limit;
}

/** Rate-limit a request by IP (and optionally by an extra key such as an email). */
export function tooManyRequests(req: Request, scope: string, limit: number, windowMs: number, extraKey?: string) {
  const byIp = isRateLimited(`${scope}:ip:${clientIp(req)}`, limit, windowMs);
  const byKey = extraKey ? isRateLimited(`${scope}:key:${extraKey.toLowerCase()}`, limit, windowMs) : false;
  return byIp || byKey;
}
