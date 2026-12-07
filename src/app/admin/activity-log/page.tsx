"use client";

import React, { useEffect, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import DataTable, { Column } from "@/components/admin/DataTable";
import type { ActivityEntry } from "@/lib/activityLog";

const COLUMNS: Column<ActivityEntry>[] = [
  {
    key: "ts",
    header: "When",
    render: (l) =>
      new Date(l.ts).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  },
  { key: "action", header: "What happened" },
  { key: "actor", header: "Who" },
  {
    key: "ok",
    header: "Result",
    render: (l) => <span className={l.ok ? "text-emerald-700" : "text-rose-700 font-semibold"}>{l.ok ? "OK" : "Failed"}</span>,
  },
  { key: "detail", header: "Detail" },
];

export default function AdminActivityLogPage() {
  const [logs, setLogs] = useState<ActivityEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);

  const load = async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/activity-log", { cache: "no-store" });
      const json = await res.json();
      if (!json.success) throw new Error(json.message);
      setLogs(json.logs);
    } catch (e: any) {
      setError(e.message || "Could not load the activity log");
    } finally {
      setIsLoading(false);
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
            <History className="w-5 h-5 text-[#218A59]" />
            Activity Log
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Form submissions, logins, admin changes, payments, scheduled jobs and server errors. Latest 500.
          </p>
        </div>
        <div className="flex items-center gap-3 self-start sm:self-auto text-xs">
          <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
            <input type="checkbox" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} />
            Failed only
          </label>
          <button
            onClick={load}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-semibold border border-slate-200 shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#218A59] ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error ? (
        <div className="p-12 text-center text-sm text-rose-700">{error}</div>
      ) : (
        <DataTable
          // Remounted on filter change so the table starts again at page 1
          key={String(failedOnly)}
          data={failedOnly ? logs.filter((l) => !l.ok) : logs}
          columns={COLUMNS}
          searchFields={["action", "actor", "detail"]}
          itemsPerPage={25}
        />
      )}
    </div>
  );
}
