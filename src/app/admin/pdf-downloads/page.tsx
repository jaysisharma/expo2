"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FileDown, Search, RefreshCw, Download, Mail, Trash2, CheckCircle2 } from "lucide-react";

type Lead = {
  id: string;
  name: string;
  email: string;
  company?: string;
  phone?: string;
  document: string;
  documentTitle?: string;
  page?: string;
  repeat?: boolean;
  ts: string;
  trafficSource?: string;
  trafficMedium?: string;
  trafficCampaign?: string;
};

const DOC_FILTERS = [
  { key: "all", label: "All documents" },
  { key: "proposal", label: "Expo Proposal" },
  { key: "bookingForm", label: "Stall Booking Form" },
  { key: "sponsorsSheet", label: "Sponsorship Rates" },
  { key: "floorPlan", label: "Floor Plan" },
];

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function sourceText(l: Lead) {
  if (!l.trafficSource || l.trafficSource === "direct") return "Direct";
  return [l.trafficSource, l.trafficCampaign].filter(Boolean).join(" · ");
}

function toCsv(rows: Lead[]) {
  const head = ["Date", "Name", "Company", "Email", "Phone", "Document", "Source", "Medium", "Campaign", "Page"];
  const esc = (v: unknown) => {
    let s = String(v ?? "");
    // Stop spreadsheet apps treating a value as a formula
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = rows.map((l) =>
    [fmtDate(l.ts), l.name, l.company, l.email, l.phone, l.documentTitle || l.document, l.trafficSource, l.trafficMedium, l.trafficCampaign, l.page]
      .map(esc)
      .join(",")
  );
  return "﻿" + [head.map(esc).join(","), ...lines].join("\r\n");
}

export default function AdminPdfDownloadsPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [docFilter, setDocFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const load = async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/pdf-leads", { cache: "no-store" });
      const json = await res.json();
      if (!json.success) throw new Error(json.message || "Could not load downloads");
      setLeads(json.leads || []);
    } catch (e: any) {
      setError(e.message || "Could not load downloads");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const filtered = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return leads.filter((l) => {
      if (docFilter !== "all" && l.document !== docFilter) return false;
      if (!q) return true;
      return [l.name, l.company, l.email, l.phone].some((v) => (v || "").toLowerCase().includes(q));
    });
  }, [leads, docFilter, searchQuery]);

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const lastWeek = leads.filter((l) => new Date(l.ts).getTime() >= weekAgo).length;
  const uniquePeople = new Set(leads.map((l) => l.email)).size;
  const topDoc = (() => {
    const counts: Record<string, number> = {};
    for (const l of leads) counts[l.documentTitle || l.document] = (counts[l.documentTitle || l.document] || 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "—";
  })();

  const exportCsv = () => {
    const blob = new Blob([toCsv(filtered)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pdf-downloads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const remove = async (l: Lead) => {
    if (!confirm(`Delete the download record for ${l.name} (${l.email})?`)) return;
    const res = await fetch(`/api/admin/pdf-leads?id=${encodeURIComponent(l.id)}`, { method: "DELETE" });
    const json = await res.json().catch(() => null);
    if (json?.success) {
      setLeads((prev) => prev.filter((x) => x.id !== l.id));
      notify("Record deleted");
    } else {
      notify("Could not delete the record");
    }
  };

  return (
    <div className="space-y-6 font-sans">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 px-4 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-800 text-xs font-semibold shadow-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#218A59] border border-emerald-200 font-mono text-[10px] font-bold uppercase">
              Leads
            </span>
            <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 tracking-tight">PDF Downloads</h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Everyone who filled in the form to download a brochure, newest first.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="px-3.5 py-2 rounded-xl bg-[#218A59] hover:bg-[#197047] text-white text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV ({filtered.length})</span>
          </button>
          <button
            onClick={load}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#218A59] ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[11px] text-slate-500 block font-mono font-bold">TOTAL DOWNLOADS</span>
          <span className="text-2xl font-bold text-slate-900">{leads.length}</span>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[11px] text-slate-500 block font-mono font-bold">LAST 7 DAYS</span>
          <span className="text-2xl font-bold text-slate-900">{lastWeek}</span>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[11px] text-slate-500 block font-mono font-bold">PEOPLE</span>
          <span className="text-2xl font-bold text-slate-900">{uniquePeople}</span>
          <span className="text-[10px] text-slate-400 block mt-0.5">Unique email addresses</span>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[11px] text-slate-500 block font-mono font-bold">MOST DOWNLOADED</span>
          <span className="text-sm font-bold text-slate-900 block mt-1.5">{topDoc}</span>
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200 overflow-x-auto">
          {DOC_FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setDocFilter(f.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                docFilter === f.key ? "bg-white text-slate-900 font-bold shadow-xs border border-slate-200" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, company, email, phone..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#218A59]"
          />
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center text-xs text-slate-400">Loading downloads...</div>
        ) : error ? (
          <div className="p-12 text-center text-sm text-rose-700">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <FileDown className="w-6 h-6 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">No downloads yet</p>
            <p className="text-xs text-slate-400">New brochure downloads will appear here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 font-mono text-[10px] uppercase">
                <tr>
                  <th className="text-left px-4 py-2.5">Date</th>
                  <th className="text-left px-4 py-2.5">Name / Company</th>
                  <th className="text-left px-4 py-2.5">Contact</th>
                  <th className="text-left px-4 py-2.5">Document</th>
                  <th className="text-left px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">{fmtDate(l.ts)}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{l.name}</div>
                      {l.company && <div className="text-slate-500">{l.company}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-800">{l.email}</div>
                      {l.phone && <div className="font-mono text-slate-500">{l.phone}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold">
                        {l.documentTitle || l.document}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{sourceText(l)}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <a
                        href={`mailto:${l.email}?subject=${encodeURIComponent("MAW presents Himalayan Green Energy Expo 2027")}`}
                        title="Email"
                        className="inline-flex p-1.5 rounded-lg text-[#234679] hover:bg-slate-100"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </a>
                      <button
                        onClick={() => remove(l)}
                        title="Delete record"
                        className="inline-flex p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
