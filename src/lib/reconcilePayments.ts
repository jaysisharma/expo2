// Asks Khalti about checkouts that never reported back (the payer closed the tab before
// returning to the site) and records the ones that were in fact paid.
import "server-only";
import { getFirebaseBoothOverrides, getFirebaseFloorPlan, getFirebasePaymentRecords } from "./firebaseDb";
import { verifyKhaltiPayment } from "./khalti";
import { expectedAmountPaisa, markOrderPaymentStatus, saveStallBooking } from "./orders";
import { logPayment } from "./paymentLog";
import { effectiveStallStatus, findOverride, isStatusTaken } from "./stallAvailability";

export type ReconcileResult = {
  checked: number;
  recorded: string[];
  /** Paid, but a person has to sort something out. */
  needsReview: { id: string; reason: string }[];
  /** Lookup failed; Khalti also answers this way for some cancelled / expired checkouts. */
  notChecked: number;
};

/** Stalls of a late-paying booking that now belong to someone else. */
async function stallsTakenByOthers(orderId: string, stalls: string[]): Promise<string[]> {
  const [overrides, floor] = await Promise.all([getFirebaseBoothOverrides(), getFirebaseFloorPlan()]);
  // Without the current stall records nothing is safe to overwrite
  if (!overrides) throw new Error("Could not read stall records");
  return stalls.filter((num) => {
    const override = findOverride(overrides, num);
    if (override?.bookingRef === orderId) return false;
    const element = (floor?.elements || []).find((el: any) => (el.number || el.id) === num);
    return isStatusTaken(effectiveStallStatus(override, element?.status));
  });
}

export async function reconcileKhaltiPayments(): Promise<ReconcileResult> {
  const records = await getFirebasePaymentRecords();
  if (!records) throw new Error("Could not load payments");

  const pending = [
    ...records.stalls.map((r) => ({ r, isStall: true })),
    ...records.registrations.map((r) => ({ r, isStall: false })),
  ].filter(({ r }) => r.khaltiPidx && r.paymentStatus !== "PAID" && !String(r.khaltiPidx).startsWith("KHALTI_"));

  const result: ReconcileResult = { checked: pending.length, recorded: [], needsReview: [], notChecked: 0 };

  // One at a time: two late payments for the same stall must not both claim it
  for (const { r, isStall } of pending) {
    try {
      const payment = await verifyKhaltiPayment(r.khaltiPidx);
      if (payment.status !== "Completed") continue;

      const expected = await expectedAmountPaisa(r.id);
      if (expected === null || Number(payment.total_amount) < expected) {
        result.needsReview.push({ id: r.id, reason: "Khalti amount does not match the booking" });
        await logPayment("needs_review", r.id, "Khalti amount does not match the booking");
        continue;
      }

      const lost = isStall ? await stallsTakenByOthers(r.id, r.stalls || []) : [];
      if (lost.length) {
        // Record the money without touching stalls that are now someone else's
        await saveStallBooking({
          id: r.id,
          paymentStatus: "PAID",
          bookingStatus: "Paid - stall conflict",
          pidx: r.khaltiPidx,
          transactionId: payment.transaction_id || "",
          paidAt: new Date().toISOString(),
        });
        const reason = `Paid, but stall ${lost.join(", ")} is now taken by another booking`;
        result.needsReview.push({ id: r.id, reason });
        await logPayment("needs_review", r.id, reason);
      } else {
        // Same path as a normal return from Khalti: books the stalls or emails the dinner pass
        await markOrderPaymentStatus(r.id, "PAID", r.khaltiPidx, payment.transaction_id);
      }
      result.recorded.push(r.id);
      await logPayment("recheck_paid", r.id, `Transaction ${payment.transaction_id || "-"}`);
    } catch (error) {
      console.warn(`[reconcile] Could not check ${r.id}:`, error);
      result.notChecked++;
      await logPayment("recheck_error", r.id, String((error as Error)?.message || error));
    }
  }
  await logPayment(
    "recheck_run",
    "-",
    `Checked ${result.checked}, recorded ${result.recorded.length}, needs review ${result.needsReview.length}, not checked ${result.notChecked}`
  );
  return result;
}
