import { withActivityLog } from "@/lib/activityLog";
import { NextResponse } from "next/server";
import { addFirebasePdfLead } from "@/lib/firebaseDb";
import { attributionFields } from "@/lib/attribution";
import { tooManyRequests } from "@/lib/rateLimit";
import { PDF_DOCS } from "@/lib/pdfs";

// POST: records who downloaded a brochure from the "Download PDF" form.
// The browser starts the download before calling this, so a failure here never blocks a download.

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const DOC_TITLES: Record<string, string> = {
  proposal: "Expo Proposal",
  bookingForm: "Stall Booking Form",
  sponsorsSheet: "Sponsorship Rates Sheet",
  floorPlan: "Floor Plan",
};

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** Match the requested file to a known brochure (by its URL or an old alias). */
function documentKey(pdfUrl: string) {
  const path = pdfUrl.split(/[?#]/)[0].toLowerCase();
  for (const [key, doc] of Object.entries(PDF_DOCS)) {
    if (doc.url.toLowerCase() === path || doc.aliases.some((a) => a.toLowerCase() === path)) return key;
  }
  return null;
}

async function handlePOST(req: Request) {
  if (tooManyRequests(req, "pdf-lead", 20, 60 * 60 * 1000)) {
    return NextResponse.json({ success: false, message: "Too many requests" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ success: false, message: "Invalid request" }, { status: 400 });
  }

  const name = clean(body.name, 120);
  const email = clean(body.email, 254).toLowerCase();
  const company = clean(body.company, 160);
  const phone = clean(body.phone, 30);
  const key = documentKey(clean(body.pdfUrl, 200));

  if (!name || !EMAIL_RE.test(email) || !key) {
    return NextResponse.json({ success: false, message: "Name, a valid email and a known document are required" }, { status: 400 });
  }

  let page = "";
  try {
    page = new URL(req.headers.get("referer") || "").pathname.slice(0, 120);
  } catch {}

  const ok = await addFirebasePdfLead({
    name,
    email,
    company,
    phone,
    document: key,
    documentTitle: DOC_TITLES[key] || key,
    page,
    repeat: body.repeat === true,
    ts: new Date().toISOString(),
    ...attributionFields(req),
  });

  return NextResponse.json({ success: ok }, { status: ok ? 200 : 500 });
}

export const POST = withActivityLog("Brochure download", handlePOST);
