"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Users,
  Search,
  Download,
  Plus,
  CheckCircle2,
  Eye,
  Trash2,
  X,
  Printer,
  Mail,
} from "lucide-react";
import { sourceLabel } from "@/lib/attribution";
import IDCardBadgePreview from "@/components/booking/IDCardBadgePreview";
import { BadgeConfig } from "@/components/booking/AdminBadgeDesigner";

/** What a paid ticket owes, as saved by the server at booking (incl. VAT), e.g. "USD 57". */
function ticketAmountDue(reg: any): string | null {
  const t = reg?.ticketDetails;
  if (!t) return null;
  const usd = (t.currency || (t.passTier === "international" ? "USD" : "NPR")) === "USD";
  const n = Number(usd ? t.totalAmountUSD : t.totalAmountNPR);
  return n > 0 ? `${usd ? "USD" : "NPR"} ${n.toLocaleString()}` : null;
}

export default function AdminRegistrationsPage() {
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPassType, setSelectedPassType] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [selectedSource, setSelectedSource] = useState("All");
  const [previewingAttendee, setPreviewingAttendee] = useState<any | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [badgeTemplates, setBadgeTemplates] = useState<{ visitor?: BadgeConfig; exhibitor?: BadgeConfig }>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [newReg, setNewReg] = useState({
    name: "",
    email: "",
    phone: "",
    organization: "",
    jobTitle: "",
    country: "Nepal",
    passType: "Trade Visitor",
    stallNumber: "",
    interests: ["Hydropower & Turbines"],
  });

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const fetchData = async () => {
    try {
      // Always bypass cache so new registrations appear immediately
      const res = await fetch(`/api/admin/data?t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      const json = await res.json();
      if (json.success) {
        setData(json.data);
      }
    } catch (e) {
      console.warn("Failed to fetch admin registrations", e);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchBadgeTemplates = async () => {
    try {
      const res = await fetch(`/api/badge-template?t=${Date.now()}`);
      const json = await res.json();
      if (json.success && json.data) {
        setBadgeTemplates(json.data);
      }
    } catch (e) {}
  };

  useEffect(() => {
    fetchData();
    fetchBadgeTemplates();

    // Auto-refresh every 60 seconds so new registrations appear without manual reload
    const interval = setInterval(() => {
      if (!document.hidden) fetchData();
    }, 60000);

    const handleTemplatesUpdated = (e: any) => {
      if (e.detail) {
        setBadgeTemplates(e.detail);
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === "hhe_badge_templates" && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed && (parsed.visitor || parsed.exhibitor)) {
            setBadgeTemplates(parsed);
          }
        } catch (err) {}
      }
    };

    window.addEventListener("hhe_badge_templates_updated", handleTemplatesUpdated);
    window.addEventListener("storage", handleStorage);
    return () => {
      clearInterval(interval);
      window.removeEventListener("hhe_badge_templates_updated", handleTemplatesUpdated);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);


  const registrations = data?.registrations || [];
  // Traffic sources present in the data, for the source filter
  const sourceOptions: string[] = Array.from(
    new Set(registrations.map((r: any) => r.trafficSource || "unknown"))
  ).sort() as string[];

  const filteredRegistrations = registrations.filter((reg: any) => {
    const matchesPass =
      selectedPassType === "All" ||
      (selectedPassType === "Visitor" && reg.passType?.includes("Visitor")) ||
      (selectedPassType === "Exhibitor" && reg.passType?.includes("Exhibitor")) ||
      (selectedPassType === "VIP" && reg.passType?.includes("VIP")) ||
      (selectedPassType === "EV Rally" && (reg.passType?.includes("EV Rally") || reg.id?.startsWith("EVR-")));

    const matchesSource = selectedSource === "All" || (reg.trafficSource || "unknown") === selectedSource;

    const matchesStatus =
      matchesSource && (selectedStatus === "All" ||
      (selectedStatus === "Checked-in" && reg.checkedIn) ||
      (selectedStatus === "Pending" && !reg.checkedIn));

    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      reg.name?.toLowerCase().includes(q) ||
      reg.email?.toLowerCase().includes(q) ||
      reg.id?.toLowerCase().includes(q) ||
      reg.organization?.toLowerCase().includes(q);

    return matchesPass && matchesStatus && matchesSearch;
  });

  const checkedInCount = registrations.filter((r: any) => r.checkedIn).length;
  const visitorCount = registrations.filter((r: any) => r.passType?.includes("Visitor")).length;
  const exhibitorCount = registrations.filter((r: any) => r.passType?.includes("Exhibitor")).length;

  const handleToggleCheckin = async (regId: string, currentStatus: boolean) => {
    setData((prev: any) => {
      if (!prev?.registrations) return prev;
      return {
        ...prev,
        registrations: prev.registrations.map((r: any) =>
          r.id === regId ? { ...r, checkedIn: !currentStatus } : r
        ),
      };
    });

    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_checkin",
          payload: { regId, checkedIn: !currentStatus },
        }),
      });
      const json = await res.json();
      if (json.success) {
        notify(`Check-in updated for ${regId}`);
      } else {
        fetchData();
      }
    } catch (e) {
      notify("Failed to update check-in");
      fetchData();
    }
  };

  // Paid tickets (Networking Dinner) must be verified before they are confirmed / get a pass
  const isPaidTicket = (reg: any) =>
    reg?.ticketDetails?.category === "Networking Dinner" || /^(GALA-|HHE27-GALA)/i.test(String(reg?.id || ""));

  const handleVerifyPayment = async (reg: any) => {
    const due = ticketAmountDue(reg);
    if (
      !window.confirm(
        `Confirm you've received the payment for ${reg.name} (${reg.id})?\n\n` +
          (due ? `Expected: ${due}${reg.paymentMethod === "bank" ? " by SWIFT wire, with the reference in the remarks" : ""}.\n\n` : "") +
          `This marks the ticket PAID and emails the guest their entry pass.`
      )
    )
      return;
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify_registration_payment", payload: { regId: reg.id } }),
      });
      const json = await res.json();
      notify(json.message || (json.success ? "Payment verified" : "Could not verify payment"));
    } catch {
      notify("Could not verify payment");
    }
    fetchData();
  };

  const handleDeleteRegistration = async (regId: string) => {
    if (!confirm(`Are you sure you want to delete ${regId}?`)) return;

    setData((prev: any) => {
      if (!prev?.registrations) return prev;
      return {
        ...prev,
        registrations: prev.registrations.filter((r: any) => r.id !== regId),
      };
    });

    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_registration",
          payload: { regId },
        }),
      });
      const json = await res.json();
      if (json.success) {
        notify("Registration removed");
      } else {
        fetchData();
      }
    } catch (e) {
      notify("Failed to delete registration");
      fetchData();
    }
  };

  const handleAddRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_registration",
          payload: newReg,
        }),
      });
      const json = await res.json();
      if (json.success) {
        notify("Attendee registered");
        setShowAddModal(false);
        setNewReg({
          name: "",
          email: "",
          phone: "",
          organization: "",
          jobTitle: "",
          country: "Nepal",
          passType: "Trade Visitor",
          stallNumber: "",
          interests: ["Hydropower & Turbines"],
        });
        fetchData();
      }
    } catch (e) {
      notify("Failed to create registration");
    }
  };

  const exportCSV = () => {
    const headers = [
      "Badge ID", "Full Name", "Email", "Phone", "Organization", "Job Title", "Pass Type", "Stall", "Country",
      "Checked In", "Registered At", "Source", "Medium", "Campaign",
    ];
    const rows = filteredRegistrations.map((r: any) => [
      r.id,
      r.name,
      r.email,
      r.phone,
      r.organization,
      r.jobTitle || "",
      r.passType,
      r.stallNumber || "—",
      r.country || "",
      r.checkedIn ? "Yes" : "No",
      r.registeredAt || "",
      r.trafficSource ? sourceLabel(r.trafficSource) : "Unknown",
      r.trafficMedium || "",
      r.trafficCampaign || "",
    ]);

    // Quote every cell, double embedded quotes, and neutralise values Excel would run as formulas
    const cell = (val: unknown) => {
      let s = val === null || val === undefined ? "" : String(val);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csv = [headers, ...rows].map((row: unknown[]) => row.map(cell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Attendees_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 font-sans">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 px-4 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-700 text-xs font-semibold shadow-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 tracking-tight">Attendee Registrations</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Registered trade visitors, exhibitors, and VIP delegates with live check-in control.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => { setIsLoading(true); fetchData(); }}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Refresh registrations"
          >
            <svg className="w-3.5 h-3.5 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
            <span>Refresh</span>
          </button>
          <Link
            href="/admin/bulk-email"
            className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold border border-emerald-200 shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5 text-emerald-600" />
            <span>Bulk Email</span>
          </Link>
          <button
            onClick={exportCSV}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 rounded-xl bg-[#218A59] hover:bg-[#1b734a] text-white font-semibold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Attendee</span>
          </button>
        </div>
      </div>

      {/* Metric chips */}
      <div className="flex flex-wrap gap-2.5 text-xs font-mono">
        <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 shadow-xs">
          Total: <strong className="text-slate-900">{registrations.length}</strong>
        </span>
        <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold shadow-xs">
          Checked In: <strong>{checkedInCount}</strong>
        </span>
        <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 shadow-xs">
          Visitors: <strong className="text-slate-900">{visitorCount}</strong>
        </span>
        <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 shadow-xs">
          Exhibitors: <strong className="text-slate-900">{exhibitorCount}</strong>
        </span>
        <span className="px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 font-semibold shadow-xs">
          EV Rally: <strong>{registrations.filter((r: any) => r.passType?.includes("EV Rally") || r.id?.startsWith("EVR-")).length}</strong>
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 overflow-x-auto">
          {["All", "Visitor", "Exhibitor", "VIP", "EV Rally"].map((type) => (
            <button
              key={type}
              onClick={() => setSelectedPassType(type)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                selectedPassType === type
                  ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {type}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedSource}
            onChange={(e) => setSelectedSource(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-[#218A59] shadow-xs cursor-pointer"
          >
            <option value="All">All Sources</option>
            {sourceOptions.map((s) => (
              <option key={s} value={s}>
                {s === "unknown" ? "Unknown (before tracking)" : sourceLabel(s)}
              </option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-[#218A59] shadow-xs cursor-pointer"
          >
            <option value="All">All Status</option>
            <option value="Checked-in">Checked In</option>
            <option value="Pending">Pending</option>
          </select>

          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, org, badge..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 placeholder-slate-400 shadow-xs focus:outline-none focus:border-[#218A59]"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 text-slate-600 font-mono text-[10px] tracking-wider border-b border-slate-200 uppercase">
              <tr>
                <th className="p-3.5 font-bold">Badge ID</th>
                <th className="p-3.5 font-bold">Name</th>
                <th className="p-3.5 font-bold">Organization</th>
                <th className="p-3.5 font-bold">Pass Type</th>
                <th className="p-3.5 font-bold">Contact</th>
                <th className="p-3.5 font-bold">Source</th>
                <th className="p-3.5 font-bold text-center">Status</th>
                <th className="p-3.5 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center">
                    <div className="flex flex-col items-center gap-2 text-slate-400">
                      <div className="w-5 h-5 rounded-full border-2 border-slate-300 border-t-[#218A59] animate-spin" />
                      <span className="text-xs">Loading registrations...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredRegistrations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <span className="text-2xl">👤</span>
                      <p className="text-sm font-medium text-slate-700">No attendees found</p>
                      <p className="text-xs text-slate-400">Try adjusting your search or filters.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRegistrations.map((reg: any) => (
                  <tr key={reg.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-3.5 font-mono font-bold text-[#234679]">
                      {reg.id}
                    </td>
                    <td className="p-3.5 font-semibold text-slate-900">
                      {reg.name}
                    </td>
                    <td className="p-3.5 text-slate-800">
                      <div className="font-medium">{reg.organization}</div>
                      <div className="text-[11px] text-slate-500">{reg.jobTitle}</div>
                    </td>
                    <td className="p-3.5">
                      <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                        {reg.passType}
                      </span>
                      {isPaidTicket(reg) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                              reg.paymentStatus === "PAID"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                          >
                            {reg.paymentStatus === "PAID"
                              ? "PAID"
                              : reg.paymentStatus === "PROOF_SUBMITTED" || reg.paymentStatus === "PENDING_QR_VERIFICATION"
                              ? "RECEIPT IN · VERIFY"
                              : reg.paymentStatus === "PENDING_WIRE"
                              ? "AWAITING SWIFT WIRE"
                              : `UNPAID · ${reg.paymentStatus || "pending"}`}
                          </span>
                          {ticketAmountDue(reg) && (
                            <span className="text-[10px] font-mono text-slate-600">{ticketAmountDue(reg)}</span>
                          )}
                          {reg.screenshotUrl && (
                            <a
                              href={reg.screenshotUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] font-semibold text-[#234679] hover:underline"
                            >
                              Payment screenshot
                            </a>
                          )}
                          {Array.isArray(reg.receipts) && reg.receipts.length > 0 && (
                            <a
                              href={reg.receipts[reg.receipts.length - 1].url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] font-semibold text-[#234679] hover:underline"
                            >
                              Receipt{reg.receipts.length > 1 ? ` (${reg.receipts.length})` : ""}
                            </a>
                          )}
                          {reg.paymentStatus !== "PAID" && (
                            <button
                              onClick={() => handleVerifyPayment(reg)}
                              className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#218A59] hover:bg-[#186a43] text-white cursor-pointer"
                            >
                              Mark paid &amp; send pass
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 text-slate-600 text-[11px]">
                      <div>{reg.email}</div>
                      <div className="font-mono text-slate-400 text-[10px]">{reg.phone}</div>
                    </td>
                    <td className="p-3.5 text-[11px] text-slate-700 whitespace-nowrap">
                      {reg.trafficSource ? (
                        <>
                          <div className="font-medium">{sourceLabel(reg.trafficSource)}</div>
                          {reg.trafficCampaign && <div className="text-[10px] text-slate-400">{reg.trafficCampaign}</div>}
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="p-3.5 text-center">
                      <button
                        onClick={() => handleToggleCheckin(reg.id, reg.checkedIn)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
                          reg.checkedIn
                            ? "text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200"
                            : "text-slate-600 bg-slate-100 hover:bg-slate-200 border border-slate-200"
                        }`}
                      >
                        {reg.checkedIn ? "Checked In" : "Pending"}
                      </button>
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setPreviewingAttendee(reg)}
                          title="View Badge"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteRegistration(reg.id)}
                          title="Delete"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ID Card Badge Modal Preview */}
      {previewingAttendee && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-semibold text-sm text-slate-900">Digital Entry Badge</h3>
              <button
                onClick={() => setPreviewingAttendee(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-600 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-2 flex justify-center">
              <IDCardBadgePreview
                name={previewingAttendee.name}
                organization={previewingAttendee.organization}
                jobTitle={previewingAttendee.jobTitle}
                stallNumber={previewingAttendee.stallNumber || "HALL A"}
                delegateId={previewingAttendee.id}
                country={previewingAttendee.country}
                role={previewingAttendee.passType?.includes("Exhibitor") ? "exhibitor" : "visitor"}
                templateConfig={
                  previewingAttendee.passType?.includes("Exhibitor")
                    ? badgeTemplates.exhibitor
                    : badgeTemplates.visitor
                }
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
              <button
                onClick={() => setPreviewingAttendee(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#218A59] hover:bg-[#1b734a] text-white font-medium cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Attendee Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-semibold text-sm text-slate-900">Add Attendee</h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddRegistration} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-mono text-slate-600 mb-1">NAME</label>
                <input
                  type="text"
                  required
                  value={newReg.name}
                  onChange={(e) => setNewReg({ ...newReg, name: e.target.value })}
                  placeholder="e.g. Aarav Sharma"
                  className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#218A59]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-mono text-slate-600 mb-1">EMAIL</label>
                  <input
                    type="email"
                    required
                    value={newReg.email}
                    onChange={(e) => setNewReg({ ...newReg, email: e.target.value })}
                    placeholder="email@domain.com"
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#218A59]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-slate-600 mb-1">PHONE</label>
                  <input
                    type="text"
                    required
                    value={newReg.phone}
                    onChange={(e) => setNewReg({ ...newReg, phone: e.target.value })}
                    placeholder="+977..."
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#218A59]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-mono text-slate-600 mb-1">ORGANIZATION</label>
                  <input
                    type="text"
                    required
                    value={newReg.organization}
                    onChange={(e) => setNewReg({ ...newReg, organization: e.target.value })}
                    placeholder="Company / Entity"
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#218A59]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-slate-600 mb-1">DESIGNATION</label>
                  <input
                    type="text"
                    value={newReg.jobTitle}
                    onChange={(e) => setNewReg({ ...newReg, jobTitle: e.target.value })}
                    placeholder="Engineer"
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#218A59]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-mono text-slate-600 mb-1">PASS TYPE</label>
                  <select
                    value={newReg.passType}
                    onChange={(e) => setNewReg({ ...newReg, passType: e.target.value })}
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#218A59] cursor-pointer"
                  >
                    <option value="Trade Visitor">Trade Visitor</option>
                    <option value="Exhibitor Pass (All Access)">Exhibitor Pass</option>
                    <option value="VIP / Government Delegate">VIP Delegate</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-slate-600 mb-1">STALL #</label>
                  <input
                    type="text"
                    value={newReg.stallNumber}
                    onChange={(e) => setNewReg({ ...newReg, stallNumber: e.target.value })}
                    placeholder="A-101 (optional)"
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#218A59]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 text-xs">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-2 rounded-xl text-slate-600 hover:text-slate-900 cursor-pointer font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#218A59] hover:bg-[#1b734a] text-white font-semibold cursor-pointer"
                >
                  Save Attendee
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
