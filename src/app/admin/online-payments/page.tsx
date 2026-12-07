"use client";

import React, { useEffect, useState } from "react";
import { CreditCard, RefreshCw, Users, Receipt, Banknote, Clock, SearchCheck } from "lucide-react";
import StatCard from "@/components/admin/StatCard";
import DataTable, { Column } from "@/components/admin/DataTable";
import type { OnlinePayment } from "@/lib/onlinePayments";
import type { ReconcileResult } from "@/lib/reconcilePayments";
import type { PaymentEvent, PaymentLogEntry } from "@/lib/paymentLog";

type Summary = {
  payments: OnlinePayment[];
  people: number;
  totalNPR: number;
  unfinished: number;
  logs: PaymentLogEntry[] | null;
};

const EVENT_LABELS: Record<PaymentEvent, string> = {
  checkout_started: "Checkout started",
  checkout_failed: "Checkout failed to start",
  paid: "Paid",
  not_paid: "Not paid",
  rejected: "Rejected",
  verify_error: "Verification error",
  recheck_paid: "Paid (found by re-check)",
  needs_review: "Needs review",
  recheck_error: "Re-check could not verify",
  recheck_run: "Re-check finished",
};

const LOG_COLUMNS: Column<PaymentLogEntry>[] = [
  { key: "ts", header: "When", render: (l) => fmtDate(l.ts) },
  { key: "event", header: "Event", render: (l) => EVENT_LABELS[l.event] || l.event },
  { key: "orderId", header: "Reference", render: (l) => <span className="font-mono">{l.orderId}</span> },
  { key: "detail", header: "Detail" },
];

const fmtDate = (iso: string) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "-";

const COLUMNS: Column<OnlinePayment>[] = [
  { key: "paidAt", header: "Paid on", render: (p) => fmtDate(p.paidAt) },
  { key: "name", header: "Name" },
  {
    key: "email",
    header: "Contact",
    render: (p) => (
      <div>
        <div>{p.email}</div>
        <div className="font-mono text-slate-500">{p.phone}</div>
      </div>
    ),
  },
  { key: "item", header: "Paid for" },
  { key: "amountNPR", header: "Amount", render: (p) => `NPR ${p.amountNPR.toLocaleString()}` },
  {
    key: "transactionId",
    header: "Reference",
    render: (p) => (
      <div className="font-mono">
        <div>{p.id}</div>
        <div className="text-slate-500">{p.transactionId}</div>
      </div>
    ),
  },
];

export default function AdminOnlinePaymentsPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/online-payments", { cache: "no-store" });
      const json = await res.json();
      if (!json.success) throw new Error(json.message || "Could not load payments");
      setData(json);
    } catch (e: any) {
      setError(e.message || "Could not load payments");
    } finally {
      setIsLoading(false);
    }
  };

  const [isChecking, setIsChecking] = useState(false);
  const [check, setCheck] = useState<ReconcileResult | null>(null);
  const [checkError, setCheckError] = useState("");

  const checkWithKhalti = async () => {
    setIsChecking(true);
    setCheck(null);
    setCheckError("");
    try {
      const res = await fetch("/api/admin/online-payments", { method: "POST" });
      const json = await res.json();
      if (!json.success) throw new Error(json.message);
      setCheck(json);
      await load();
    } catch (e: any) {
      setCheckError(e.message || "Could not check with Khalti");
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-[#218A59]" />
            Online Payments
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Payments verified by Khalti. Bank transfers and QR payments are not included.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
        <button
          onClick={checkWithKhalti}
          disabled={isChecking}
          className="px-3.5 py-2 rounded-xl bg-[#218A59] hover:bg-[#197047] text-white text-xs font-semibold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <SearchCheck className="w-3.5 h-3.5" />
          <span>{isChecking ? "Checking..." : "Check with Khalti"}</span>
        </button>
        <button
          onClick={load}
          className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 shadow-xs flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#218A59] ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
        </div>
      </div>

      {checkError && <div className="text-sm text-rose-700">{checkError}</div>}
      {check && (
        <div className="p-4 rounded-2xl bg-white border border-slate-200 text-xs text-slate-700 space-y-1">
          <p className="font-semibold">
            Checked {check.checked} unfinished checkout(s). Found and recorded {check.recorded.length} paid.
            {check.notChecked > 0 && ` ${check.notChecked} could not be checked (often cancelled or expired).`}
          </p>
          {check.needsReview.map((r) => (
            <p key={r.id} className="text-rose-700">
              <span className="font-mono">{r.id}</span>: {r.reason}
            </p>
          ))}
        </div>
      )}

      {error ? (
        <div className="p-12 text-center text-sm text-rose-700">{error}</div>
      ) : !data ? (
        <div className="p-12 text-center text-xs text-slate-400">Loading payments...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard title="People who paid" value={data.people} subtitle="Unique email addresses" icon={Users} />
            <StatCard title="Payments" value={data.payments.length} subtitle="Completed online" icon={Receipt} />
            <StatCard title="Amount collected" value={`NPR ${data.totalNPR.toLocaleString()}`} subtitle="Before gateway fees" icon={Banknote} />
            <StatCard title="Not completed" value={data.unfinished} subtitle="Checkout started, no verified payment" icon={Clock} />
          </div>
          <DataTable
            data={data.payments}
            columns={COLUMNS}
            searchFields={["name", "email", "phone", "id", "transactionId"]}
          />
          {data.logs ? (
            <DataTable
              title="Activity log"
              subtitle="Latest 200 online payment events, newest first"
              data={data.logs}
              columns={LOG_COLUMNS}
              searchFields={["orderId", "event", "detail"]}
            />
          ) : (
            <div className="text-sm text-rose-700">Could not load the activity log.</div>
          )}
        </>
      )}
    </div>
  );
}
