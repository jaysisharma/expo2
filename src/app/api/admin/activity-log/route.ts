import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/session";
import { getActivityLogs, type ActivityEntry } from "@/lib/activityLog";
import { getPaymentLogs } from "@/lib/paymentLog";

export const dynamic = "force-dynamic";

// GET: the latest website activity, payment events included. Admin only.
export async function GET(req: Request) {
  if (!(await getAdminSession(req))) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  const [activity, payments] = await Promise.all([getActivityLogs(), getPaymentLogs(500)]);
  if (!activity || !payments) {
    return NextResponse.json({ success: false, message: "Could not load the activity log" }, { status: 500 });
  }
  const paymentEntries: ActivityEntry[] = payments.map((p) => ({
    ts: p.ts,
    action: `Payment: ${p.event.replace(/_/g, " ")}`,
    actor: "System",
    ok: !["checkout_failed", "rejected", "verify_error", "needs_review", "recheck_error"].includes(p.event),
    detail: [p.orderId === "-" ? "" : p.orderId, p.detail].filter(Boolean).join(" · "),
  }));
  const logs = [...activity, ...paymentEntries].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 500);
  return NextResponse.json({ success: true, logs }, { headers: { "Cache-Control": "no-store" } });
}
