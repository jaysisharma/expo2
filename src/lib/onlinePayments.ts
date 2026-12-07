// Which bookings / tickets were paid through the online payment gateway (Khalti).
export type OnlinePayment = {
  id: string;
  type: "stall" | "dinner";
  name: string;
  email: string;
  phone: string;
  item: string;
  amountNPR: number;
  transactionId: string;
  paidAt: string;
};

// pidx values made up by the local-development checkout simulator (lib/khalti), where no money moves
const isSimulated = (pidx: string) => pidx.startsWith("KHALTI_");

export function summarizeOnlinePayments(stalls: any[], registrations: any[]) {
  const payments: OnlinePayment[] = [];
  let unfinished = 0;

  const add = (r: any, type: OnlinePayment["type"]) => {
    // `khaltiPidx` is saved when a checkout starts; `pidx` only once Khalti verifies the money.
    // Bank / QR payments an admin marks as paid have no `pidx`, so they are not counted.
    const pidx = String(r.pidx || "");
    const started = String(r.khaltiPidx || "");
    if (isSimulated(pidx || started)) return;
    if (r.paymentStatus !== "PAID" || !pidx) {
      if (started && r.paymentStatus !== "PAID") unfinished++;
      return;
    }
    const t = r.ticketDetails || {};
    payments.push({
      id: String(r.id),
      type,
      name: String((type === "stall" ? r.company || r.contactPerson : r.name) || "-"),
      email: String(r.email || ""),
      phone: String(r.phone || ""),
      item: type === "stall" ? `Stall ${(r.stalls || []).join(", ")}` : `Dinner × ${t.quantity || 1}`,
      amountNPR: Number(type === "stall" ? r.amountNPR : t.totalAmountNPR) || 0,
      transactionId: String(r.transactionId || ""),
      paidAt: String(r.paidAt || ""),
    });
  };

  stalls.forEach((r) => add(r, "stall"));
  registrations.forEach((r) => add(r, "dinner"));
  payments.sort((a, b) => b.paidAt.localeCompare(a.paidAt));

  return {
    payments,
    // One person = one email address, however many times they paid
    people: new Set(payments.map((p) => p.email.trim().toLowerCase() || p.id)).size,
    totalNPR: payments.reduce((sum, p) => sum + p.amountNPR, 0),
    unfinished,
  };
}
