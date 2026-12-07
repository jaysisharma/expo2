import { withActivityLog } from "@/lib/activityLog";
import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/session";
import { deleteFirebasePdfLead, getFirebasePdfLeads } from "@/lib/firebaseDb";

export const dynamic = "force-dynamic";

// GET: every brochure download (newest first). Admin only.
export async function GET(req: Request) {
  if (!(await getAdminSession(req))) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  const leads = await getFirebasePdfLeads();
  if (leads === null) {
    return NextResponse.json({ success: false, message: "Could not load downloads" }, { status: 500 });
  }
  return NextResponse.json({ success: true, leads }, { headers: { "Cache-Control": "no-store" } });
}

// DELETE ?id=…: remove one download record (e.g. a test entry or a removal request). Admin only.
async function handleDELETE(req: Request) {
  if (!(await getAdminSession(req))) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ success: false, message: "Invalid id" }, { status: 400 });
  }
  const ok = await deleteFirebasePdfLead(id);
  return NextResponse.json({ success: ok }, { status: ok ? 200 : 500 });
}

export const DELETE = withActivityLog("PDF download record deleted", handleDELETE);
