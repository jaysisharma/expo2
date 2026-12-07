// A history of online-payment events, kept in Firestore (server logs on Vercel are short-lived).
// No names or contact details: the order ID leads to the booking.
import "server-only";
import { addDoc, collection, db, getDocs, limit, orderBy, query } from "./firestoreServer";

export type PaymentEvent =
  | "checkout_started"
  | "checkout_failed"
  | "paid"
  | "not_paid"
  | "rejected"
  | "verify_error"
  | "recheck_paid"
  | "needs_review"
  | "recheck_error"
  | "recheck_run";

export type PaymentLogEntry = { ts: string; event: PaymentEvent; orderId: string; detail: string };

const COLLECTION = "payment_logs";

/** Never throws: a logging problem must not break a payment. */
export async function logPayment(event: PaymentEvent, orderId: string, detail = "") {
  const entry: PaymentLogEntry = {
    ts: new Date().toISOString(),
    event,
    orderId: orderId.slice(0, 60),
    detail: detail.slice(0, 300),
  };
  console.log("[payment]", JSON.stringify(entry));
  try {
    await addDoc(collection(db, COLLECTION), entry);
  } catch (error) {
    console.warn("[payment] Could not save the log entry:", error);
  }
}

export async function getPaymentLogs(max = 200): Promise<PaymentLogEntry[] | null> {
  try {
    const snap = await getDocs(query(collection(db, COLLECTION), orderBy("ts", "desc"), limit(max)));
    return snap.docs.map((d) => d.data() as PaymentLogEntry);
  } catch (error) {
    console.warn("[payment] Could not read the log:", error);
    return null;
  }
}
