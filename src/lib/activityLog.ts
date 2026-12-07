// What happened on the website: every request that changes something, scheduled jobs and
// server errors. Form contents are never stored, only what was done, by whom and the result.
import "server-only";
import { after } from "next/server";
import { addDoc, collection, db, getDocs, limit, orderBy, query } from "./firestoreServer";
import { getStaffOrAdminSession } from "./session";

export type ActivityEntry = {
  ts: string;
  action: string;
  /** Admin / staff email, "Scheduled job" or "Visitor". */
  actor: string;
  ok: boolean;
  detail: string;
};

const COLLECTION = "activity_logs";

/** Never throws: a logging problem must not break the website. */
export async function logActivity(entry: Omit<ActivityEntry, "ts">) {
  try {
    await addDoc(collection(db, COLLECTION), {
      ts: new Date().toISOString(),
      ...entry,
      action: entry.action.slice(0, 120),
      detail: entry.detail.slice(0, 300),
    });
  } catch (error) {
    console.warn("[activity] Could not save the log entry:", error);
  }
}

export async function getActivityLogs(max = 500): Promise<ActivityEntry[] | null> {
  try {
    const snap = await getDocs(query(collection(db, COLLECTION), orderBy("ts", "desc"), limit(max)));
    return snap.docs.map((d) => d.data() as ActivityEntry);
  } catch (error) {
    console.warn("[activity] Could not read the log:", error);
    return null;
  }
}

/** The `action` name some admin endpoints take in their JSON body (never the rest of the body). */
async function bodyAction(req: Request) {
  if (!req.headers.get("content-type")?.includes("application/json")) return "";
  const body = await req.clone().json().catch(() => null);
  return typeof body?.action === "string" ? body.action : "";
}

/** Wraps an API route handler so each call is recorded once the response has been sent. */
export function withActivityLog<R extends Request, A extends unknown[]>(label: string, handler: (req: R, ...args: A) => Promise<Response>) {
  return async (req: R, ...args: A): Promise<Response> => {
    const action = await bodyAction(req).catch(() => "");
    // A handler that throws is recorded by onRequestError (src/instrumentation.ts)
    const res = await handler(req, ...args);
    const copy = res.status >= 400 ? res.clone() : null;
    after(async () => {
      const session = await getStaffOrAdminSession(req).catch(() => null);
      const isCron = !!process.env.CRON_SECRET && req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`;
      const body = copy ? await copy.json().catch(() => null) : null;
      const reason = body?.error || body?.message;
      await logActivity({
        action: action ? `${label}: ${action}` : label,
        actor: session?.email || (isCron ? "Scheduled job" : "Visitor"),
        ok: res.status < 400,
        detail: [`HTTP ${res.status}`, typeof reason === "string" ? reason : ""].filter(Boolean).join(" · "),
      });
    });
    return res;
  };
}
