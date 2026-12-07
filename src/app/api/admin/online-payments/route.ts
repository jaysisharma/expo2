import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/session";
import { getFirebasePaymentRecords } from "@/lib/firebaseDb";
import { summarizeOnlinePayments } from "@/lib/onlinePayments";
import { reconcileKhaltiPayments } from "@/lib/reconcilePayments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET: who has paid through the online gateway. Admin only.
export async function GET(req: Request) {
  if (!(await getAdminSession(req))) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  const records = await getFirebasePaymentRecords();
  if (!records) {
    return NextResponse.json({ success: false, message: "Could not load payments" }, { status: 500 });
  }
  return NextResponse.json(
    { success: true, ...summarizeOnlinePayments(records.stalls, records.registrations) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// POST: ask Khalti about unfinished checkouts and record the paid ones. Admin only.
export async function POST(req: Request) {
  if (!(await getAdminSession(req))) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ success: true, ...(await reconcileKhaltiPayments()) });
  } catch (error: any) {
    console.error("[reconcile] Failed:", error);
    return NextResponse.json({ success: false, message: "Could not check with Khalti" }, { status: 500 });
  }
}
