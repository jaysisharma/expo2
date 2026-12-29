import { NextRequest, NextResponse } from "next/server";
import {
  addFirebaseTrafficVisit,
  getFirebaseTrafficVisits,
  getFirebaseCrawlerStats,
  addFirebaseFunnelEvent,
  getFirebaseFunnelEvents,
} from "@/lib/firebaseDb";
import { detectCrawler } from "@/lib/crawlers";
import { getAdminSession, getStaffOrAdminSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const FUNNEL_FLOWS = ["registration", "stall_booking", "dinner", "ev_rally", "contact", "payment"];
const FUNNEL_STEPS = ["start", "submit", "success", "failed"];

function str(value: unknown, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function deviceFromUA(ua: string) {
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobi|android|iphone/i.test(ua)) return "mobile";
  return "desktop";
}

// POST: record one visit (sent once per browser session by TrafficSourceTracker)
export async function POST(req: NextRequest) {
  try {
    const ua = req.headers.get("user-agent") || "";
    if (detectCrawler(ua)) return NextResponse.json({ success: true, skipped: "bot" });
    // Logged-in admins and staff browsing or testing the site aren't real visitors
    if (await getStaffOrAdminSession(req)) return NextResponse.json({ success: true, skipped: "team" });

    const body = await req.json().catch(() => ({}));

    // Funnel step (form started / submitted, payment succeeded / failed)
    if (body.type === "funnel") {
      if (!FUNNEL_FLOWS.includes(body.flow) || !FUNNEL_STEPS.includes(body.step)) {
        return NextResponse.json({ success: false }, { status: 400 });
      }
      await addFirebaseFunnelEvent({
        flow: body.flow,
        step: body.step,
        source: str(body.source, 100).toLowerCase() || "direct",
        page: str(body.page, 200) || "/",
        device: deviceFromUA(ua),
        ts: new Date().toISOString(),
      });
      return NextResponse.json({ success: true });
    }

    const source = str(body.source, 100).toLowerCase();
    if (!source) return NextResponse.json({ success: false }, { status: 400 });

    await addFirebaseTrafficVisit({
      source,
      medium: str(body.medium, 50).toLowerCase() || "direct",
      campaign: str(body.campaign, 100).toLowerCase(),
      referrer: str(body.referrer, 200).toLowerCase(),
      landingPage: str(body.landingPage, 300) || "/",
      device: deviceFromUA(ua),
      country: req.headers.get("x-vercel-ip-country") || req.headers.get("cf-ipcountry") || "",
      ts: new Date().toISOString(),
    });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

// The report covers thousands of records, so keep them and only fetch what is new
const RECHECK_MS = 10 * 60_000;
const RELOAD_MS = 12 * 60 * 60_000;
let store: { since: string; fullAt: number; at: number; visits: any[]; crawlers: any[]; funnel: any[] } | null = null;

function merge(old: any[], fresh: any[]) {
  const byId = new Map(old.map((row) => [row.id, row]));
  for (const row of fresh) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => String(b.ts || b.date).localeCompare(String(a.ts || a.date)));
}

async function loadRows(since: string) {
  const now = Date.now();
  const usable = store && store.since <= since && now - store.fullAt < RELOAD_MS ? store : null;
  if (usable && now - usable.at < RECHECK_MS) return usable;

  const from = usable ? new Date(usable.at - RECHECK_MS).toISOString() : since;
  const [visits, crawlers, funnel] = await Promise.all([
    getFirebaseTrafficVisits(from),
    getFirebaseCrawlerStats(from.slice(0, 10)),
    getFirebaseFunnelEvents(from),
  ]);
  if (visits === null || crawlers === null || funnel === null) return usable;

  store = usable
    ? { ...usable, at: now, visits: merge(usable.visits, visits), crawlers: merge(usable.crawlers, crawlers), funnel: merge(usable.funnel, funnel) }
    : { since, fullAt: now, at: now, visits, crawlers, funnel };
  return store;
}

// GET: admin-only list of visits for the last N days
export async function GET(req: NextRequest) {
  if (!(await getAdminSession(req))) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days")) || 30, 1), 365);
  const since = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = await loadRows(since);

  return NextResponse.json(
    {
      success: rows !== null,
      visits: rows?.visits.filter((v) => v.ts >= since) ?? [],
      crawlers: rows?.crawlers.filter((c) => c.date >= since.slice(0, 10)) ?? [],
      funnel: rows?.funnel.filter((f) => f.ts >= since) ?? [],
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
