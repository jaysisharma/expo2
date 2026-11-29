import { NextResponse } from "next/server";
import { findOrder } from "@/lib/orders";

export const dynamic = "force-dynamic";

const positive = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// GET ?id=<order reference>: the real payment status and amount due of a booking / ticket, so
// pages never show "confirmed" or an amount just because the URL says so. No personal details.
export async function GET(req: Request) {
  const id = (new URL(req.url).searchParams.get("id") || "").trim();
  if (!/^[A-Za-z0-9-]{4,40}$/.test(id)) {
    return NextResponse.json({ found: false }, { status: 400 });
  }
  const order = await findOrder(id).catch(() => null);
  if (!order) return NextResponse.json({ found: false }, { status: 404 });

  const r = order.record;
  const t = r.ticketDetails || {};
  // Amounts as saved by the server at checkout (incl. VAT)
  const amountNPR =
    order.kind === "stall" ? positive(r.packageTariffNPR) ?? positive(r.amountNPR) : positive(t.totalAmountNPR);
  const amountUSD =
    order.kind === "stall" ? positive(r.packageTariffUSD) ?? positive(r.amountUSD) : positive(t.totalAmountUSD);
  // Tickets record which currency they pay in; stalls can pay in either
  const currency = order.kind === "registration" ? (t.currency || (t.passTier === "international" ? "USD" : "NPR")) : null;

  return NextResponse.json(
    {
      found: true,
      kind: order.kind,
      paymentStatus: String(r.paymentStatus || ""),
      amountNPR,
      amountUSD,
      currency,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
