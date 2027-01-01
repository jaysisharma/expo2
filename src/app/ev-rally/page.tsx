"use client";

import React, { useState } from "react";
import { trackFunnel } from "@/lib/funnel";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Camera,
  CarFront,
  Video,
  Gift,
  Check,
} from "lucide-react";
import confetti from "canvas-confetti";

/* ── Brand colours taken from the printed registration form ── */
const NAVY = "#1d3f7a";
const GREEN_BAR = "bg-gradient-to-r from-[#3f9b3a] via-[#2f9446] to-[#16885a]";
const NAVY_BAR = "bg-[#1d3f7a]";

const PARTICIPATION_TYPES = ["Individual", "Organization / Company", "EV Club / Group", "Media"] as const;
const VEHICLE_TYPES = ["EV Four-Wheeler", "EV Two-Wheeler"] as const;
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const CONTESTS = [
  { id: "Selfie Contest", icon: Camera, className: "bg-[#dc2638] hover:bg-[#c71f30]" },
  { id: "Best Car Decoration", icon: CarFront, className: "bg-[#9b5de5] hover:bg-[#8a4bd6]" },
  { id: "One-Minute Video", icon: Video, className: "bg-[#1f4fa8] hover:bg-[#1a4392]" },
] as const;

const HASHTAGS = ["#GREENNERGY  #EV", "#HIMALAYANGREENENERGYEXPO", "#GREENDRIVECARNIVAL"];

const TERMS = [
  "Only registered and insured electric vehicles can participate.",
  "Carry a valid driving licence, bluebook and insurance papers.",
  "Report at Bhrikutimandap by 8:00 AM with the official sticker and ID.",
  "Helmets for two-wheelers and seat belts for four-wheelers are mandatory.",
  "Follow traffic rules and marshals' instructions. No racing, overtaking the lead vehicle or stunts.",
  "Zero tolerance for alcohol or drugs.",
  "Participants take part at their own risk.",
  "The organizers' decision is final.",
];

const EMPTY_FORM = {
  participationType: "Individual" as string,
  organization: "",
  fullName: "",
  phone: "",
  email: "",
  address: "",
  driverLicenseNumber: "",
  bloodGroup: "",
  emergencyContact: "",
  socialHandle: "",
  vehicleType: "EV Four-Wheeler" as string,
  vehicleMakeModel: "",
  vehicleColour: "",
  registrationNumber: "",
  ownerName: "",
  validBluebook: false,
  rangeKm: "",
  totalParticipants: "1",
  participants: [
    { name: "", phone: "" },
    { name: "", phone: "" },
    { name: "", phone: "" },
  ],
  contests: [] as string[],
  agreeToTerms: false,
  signature: "",
};

/* ── Small presentational helpers ── */

function SectionCard({
  letter,
  title,
  tone,
  children,
}: {
  letter: string;
  title: string;
  tone: "green" | "navy";
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[22px] bg-white/85 backdrop-blur-sm shadow-[0_10px_30px_-12px_rgba(29,63,122,0.35)] ring-1 ring-white overflow-hidden">
      <div className={`${tone === "green" ? GREEN_BAR : NAVY_BAR} flex items-center gap-3 px-4 sm:px-6 py-3`}>
        <span
          className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-sm font-extrabold shrink-0"
          style={{ color: tone === "green" ? "#16885a" : NAVY }}
        >
          {letter}
        </span>
        <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">{title}</h2>
      </div>
      <div className="px-4 sm:px-6 py-5 space-y-4">{children}</div>
    </section>
  );
}

/** A label + underline input, mirroring the "Label ________" lines of the printed form. */
function LineField({
  label,
  required,
  className = "",
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; required?: boolean; className?: string }) {
  return (
    <label className={`flex flex-col sm:flex-row sm:items-end gap-1 sm:gap-3 ${className}`}>
      <span className="text-sm font-bold whitespace-nowrap" style={{ color: NAVY }}>
        {label}
        {required && <span className="text-rose-500"> *</span>}
      </span>
      <input
        {...input}
        required={required}
        className="flex-1 min-w-0 bg-transparent border-0 border-b-[1.5px] border-[#1d3f7a]/70 px-1 py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#16885a] focus:bg-emerald-50/40 transition-colors"
      />
    </label>
  );
}

/** Square checkbox-style option used for single-choice questions (participation / vehicle type). */
function BoxOption({ label, checked, onClick }: { label: string; checked: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer group"
    >
      <span
        className={`w-[18px] h-[18px] rounded-[5px] border-[1.5px] flex items-center justify-center transition-colors ${
          checked ? "bg-[#1d3f7a] border-[#1d3f7a]" : "border-[#1d3f7a]/70 bg-white group-hover:border-[#16885a]"
        }`}
      >
        {checked && <Check className="w-3 h-3 text-white" strokeWidth={3.5} />}
      </span>
      <span className={checked ? "font-semibold text-slate-900" : ""}>{label}</span>
    </button>
  );
}

export default function EVRallyPage() {
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [registeredId, setRegisteredId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const set = <K extends keyof typeof EMPTY_FORM>(key: K, value: (typeof EMPTY_FORM)[K]) =>
    setFormData((prev) => ({ ...prev, [key]: value }));

  const setParticipant = (index: number, field: "name" | "phone", value: string) =>
    setFormData((prev) => ({
      ...prev,
      participants: prev.participants.map((p, i) => (i === index ? { ...p, [field]: value } : p)),
    }));

  const toggleContest = (id: string) =>
    setFormData((prev) => ({
      ...prev,
      contests: prev.contests.includes(id) ? prev.contests.filter((c) => c !== id) : [...prev.contests, id],
    }));

  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!formData.fullName || !formData.email || !formData.phone) {
      setErrorMsg("Please complete the driver / rider name, mobile and email in Section A.");
      return;
    }
    if (!formData.vehicleMakeModel || !formData.registrationNumber) {
      setErrorMsg("Please add your vehicle's brand & model and registration number in Section B.");
      return;
    }
    if (!formData.agreeToTerms || !formData.signature.trim()) {
      setErrorMsg("Please tick the declaration and type your full name as your signature in Section C.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/ev-rally", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          participants: formData.participants.filter((p) => p.name.trim() || p.phone.trim()),
        }),
      });

      const json = await res.json();
      if (json.success && json.rallyId) {
        trackFunnel("ev_rally", "submit");
        setRegisteredId(json.rallyId);
        window.scrollTo({ top: 0, behavior: "smooth" });
        try {
          confetti({
            particleCount: 75,
            spread: 60,
            origin: { y: 0.6 },
            colors: ["#16885a", "#3f9b3a", "#1d3f7a", "#e6007e"],
          });
        } catch {}
      } else {
        setErrorMsg(json.message || "Failed to submit registration. Please try again.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Network error. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen text-slate-900 overflow-hidden bg-[linear-gradient(to_bottom,#dee3e7_0,#dee3e7_700px,#d3d9de_100%)]">
      {/* Soft misty-mountain backdrop, like the printed form. The top stays the exact colour
          of the cropped logo artwork (#dee3e7) so the logo blends in seamlessly. */}
      <div aria-hidden className="absolute inset-x-0 top-[520px] h-[420px] pointer-events-none opacity-60 bg-[radial-gradient(60%_45%_at_15%_70%,#c9d0d6_0,transparent_70%),radial-gradient(55%_40%_at_85%_65%,#c9d0d6_0,transparent_70%)]" />

      <div className="relative max-w-4xl mx-auto px-4 sm:px-6 pt-24 sm:pt-28 pb-16">
        {/* ── Header: organisers + logo + theme line + ribbon ── */}
        <header className="relative">
          <div className="flex justify-center sm:justify-end">
            <Image
              src="/images/ev-rally/gdc-organisers-v2.webp"
              alt="Jointly organised by IPPAN and Event Solution"
              width={275}
              height={98}
              className="w-[200px] sm:w-[230px] h-auto"
            />
          </div>

          <div className="flex justify-center -mt-1 sm:-mt-10">
            <Image
              src="/images/ev-rally/gdc-logo.webp"
              alt="Green Drive Carnival — World Heritage to Hydro Heritage. Sub event of MAW presents Himalayan Green Energy Expo. Poush 25th, 2083 | Jan 9th, 2027 | Saturday"
              width={470}
              height={355}
              priority
              className="w-full max-w-[430px] h-auto [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]"
            />
          </div>

          <div className="mt-3 mx-auto max-w-xl border-y border-[#1d3f7a]/50 py-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] sm:text-sm tracking-wide uppercase" style={{ color: NAVY }}>
            <span>Cultural Heritage</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#1d3f7a]" />
            <span>Energy Heritage</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#1d3f7a]" />
            <span>Electric Mobility</span>
          </div>

          {/* Racing ribbon */}
          <div className="mt-6 flex items-center justify-center gap-2 sm:gap-3">
            <span aria-hidden className="hidden sm:block h-6 w-32 bg-[repeating-linear-gradient(115deg,#1f2937_0_5px,transparent_5px_10px)] [mask-image:linear-gradient(to_right,transparent,black)]" />
            <h1 className="relative px-8 sm:px-12 py-2 text-xl sm:text-3xl font-extrabold italic text-white tracking-wide [clip-path:polygon(4%_0,100%_0,96%_100%,0_100%)] bg-gradient-to-r from-[#3f9b3a] via-[#2f9446] to-[#16885a] shadow-lg">
              {registeredId ? "REGISTRATION CONFIRMED" : "REGISTRATION FORM"}
            </h1>
            <span aria-hidden className="hidden sm:block h-6 w-32 bg-[repeating-linear-gradient(115deg,#1f2937_0_5px,transparent_5px_10px)] [mask-image:linear-gradient(to_left,transparent,black)]" />
          </div>
        </header>

        <div className="mt-8">
          {registeredId ? (
            /* ── Success Screen ── */
            <SectionCard letter="✓" title="You're on the grid!" tone="green">
              <div className="text-center space-y-5 py-2">
                <CheckCircle2 className="w-12 h-12 text-[#16885a] mx-auto" />
                <p className="text-sm text-slate-700 max-w-lg mx-auto">
                  Your Green Drive Carnival registration ID is{" "}
                  <strong className="font-mono text-base" style={{ color: NAVY }}>{registeredId}</strong>. A
                  confirmation has been sent to <strong>{formData.email}</strong>.
                </p>

                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-left text-sm space-y-2 max-w-md mx-auto">
                  {[
                    ["Driver / Rider", formData.fullName],
                    ["Vehicle", `${formData.vehicleType} · ${formData.vehicleMakeModel}`],
                    ["Registration No.", formData.registrationNumber],
                    ["Reporting", "Bhrikutimandap · 8:00 AM"],
                    ["Flag-Off", "9:00 AM · Saturday, 9 Jan 2027"],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-1 border-b border-slate-200/70 last:border-0">
                      <span className="text-slate-500">{k}</span>
                      <span className="font-semibold text-slate-800 text-right">{v}</span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setRegisteredId(null);
                      setFormData(EMPTY_FORM);
                    }}
                    className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-50 transition-all cursor-pointer"
                  >
                    Register Another Vehicle
                  </button>
                  <Link
                    href="/"
                    className="px-6 py-2.5 rounded-xl bg-[#16885a] hover:bg-[#127349] text-white font-bold text-xs shadow-md transition-all inline-flex items-center gap-2"
                  >
                    <span>Return to Home</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </SectionCard>
          ) : (
            <form
              onSubmit={handleSubmit}
              onFocusCapture={() => trackFunnel("ev_rally", "start")}
              className="space-y-6"
            >
              {/* Mandatory registration deadline notice */}
              <div
                role="note"
                className="rounded-2xl bg-[#dc2638] text-white px-5 py-3.5 shadow-md flex items-start sm:items-center gap-3 ring-1 ring-white/25"
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 sm:mt-0" />
                <p className="text-sm sm:text-[15px] leading-snug">
                  <strong className="font-extrabold uppercase tracking-wide">Registration Mandatory to Participate</strong>
                  <span className="block sm:inline sm:ml-2 font-medium text-white/95">
                    Deadline: <strong className="font-extrabold underline underline-offset-2">Tuesday, 5 January 2027 (Poush 21, 2083)</strong>. Pre-registration is required for every vehicle joining the rally.
                  </span>
                </p>
              </div>

              {/* A. Participant Details */}
              <SectionCard letter="A" title="Participant Details" tone="green">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4" role="radiogroup" aria-label="Participation type">
                  <span className="text-sm font-bold whitespace-nowrap" style={{ color: NAVY }}>Participation Type</span>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {PARTICIPATION_TYPES.map((t) => (
                      <BoxOption key={t} label={t} checked={formData.participationType === t} onClick={() => set("participationType", t)} />
                    ))}
                  </div>
                </div>
                <LineField label="Name of organization (if any)" value={formData.organization} onChange={(e) => set("organization", e.target.value)} />
                <LineField label="Driver / Rider Full Name" required value={formData.fullName} onChange={(e) => set("fullName", e.target.value)} autoComplete="name" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <LineField label="Mobile / WhatsApp" required type="tel" value={formData.phone} onChange={(e) => set("phone", e.target.value)} autoComplete="tel" />
                  <LineField label="Email" required type="email" value={formData.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" />
                </div>
                <LineField label="Address" value={formData.address} onChange={(e) => set("address", e.target.value)} autoComplete="street-address" />
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4">
                  <LineField label="Driving Licence No.:" value={formData.driverLicenseNumber} onChange={(e) => set("driverLicenseNumber", e.target.value)} />
                  <label className="flex items-end gap-3">
                    <span className="text-sm font-bold whitespace-nowrap" style={{ color: NAVY }}>Blood Group</span>
                    <select
                      value={formData.bloodGroup}
                      onChange={(e) => set("bloodGroup", e.target.value)}
                      className="w-24 bg-transparent border-0 border-b-[1.5px] border-[#1d3f7a]/70 px-1 py-1 text-sm focus:outline-none focus:border-[#16885a]"
                    >
                      <option value="">—</option>
                      {BLOOD_GROUPS.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <LineField label="Emergency Contact (Name & No.)" value={formData.emergencyContact} onChange={(e) => set("emergencyContact", e.target.value)} />
                <LineField label="Facebook / TikTok / Instagram Handle" value={formData.socialHandle} onChange={(e) => set("socialHandle", e.target.value)} placeholder="@yourhandle" />
              </SectionCard>

              {/* B. Vehicle Details */}
              <SectionCard letter="B" title="Vehicle Details" tone="navy">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4" role="radiogroup" aria-label="Vehicle type">
                  <span className="text-sm font-bold whitespace-nowrap" style={{ color: NAVY }}>Vehicle Type</span>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {VEHICLE_TYPES.map((t) => (
                      <BoxOption key={t} label={t} checked={formData.vehicleType === t} onClick={() => set("vehicleType", t)} />
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr] gap-4">
                  <LineField label="Brand & model" required value={formData.vehicleMakeModel} onChange={(e) => set("vehicleMakeModel", e.target.value)} placeholder="e.g. BYD Atto 3" />
                  <LineField label="Colour" value={formData.vehicleColour} onChange={(e) => set("vehicleColour", e.target.value)} />
                </div>
                <LineField label="Vehicle Registration No." required value={formData.registrationNumber} onChange={(e) => set("registrationNumber", e.target.value)} />
                <LineField label="Owner's Name (if different from driver)" value={formData.ownerName} onChange={(e) => set("ownerName", e.target.value)} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:items-end">
                  <div className="flex items-center gap-4">
                    <span className="text-sm font-bold" style={{ color: NAVY }}>Valid Bluebook</span>
                    <BoxOption label="Yes" checked={formData.validBluebook} onClick={() => set("validBluebook", !formData.validBluebook)} />
                  </div>
                  <LineField label="Range on full charge (KM)" type="number" min={0} inputMode="numeric" value={formData.rangeKm} onChange={(e) => set("rangeKm", e.target.value)} />
                </div>
              </SectionCard>

              {/* C. Declaration */}
              <SectionCard letter="C" title="Declaration" tone="green">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.agreeToTerms}
                    onChange={(e) => set("agreeToTerms", e.target.checked)}
                    className="mt-1 w-[18px] h-[18px] rounded-[5px] accent-[#1d3f7a] shrink-0"
                  />
                  <span className="text-sm text-slate-700 leading-relaxed sm:text-justify">
                    I confirm that the information above is true. I hold a valid driving licence and my vehicle has a valid
                    bluebook and insurance. I have read and agree to follow the Rules of the Carnival. I take part at my own
                    risk and will not hold the organizers responsible for any accident, injury, loss or damage. I agree that
                    the photos and videos taken during the event may be used by organizers for promotion.
                  </span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr] gap-4 pt-2">
                  <LineField label="Signature" required value={formData.signature} onChange={(e) => set("signature", e.target.value)} placeholder="Type your full name" className="[&_input]:italic [&_input]:font-medium" />
                  <LineField label="Date" value={today} readOnly tabIndex={-1} />
                </div>
              </SectionCard>

              {/* D. Participants */}
              <SectionCard letter="D" title="Participants" tone="navy">
                <LineField label="Total number of participants" type="number" min={1} max={10} inputMode="numeric" value={formData.totalParticipants} onChange={(e) => set("totalParticipants", e.target.value)} className="sm:max-w-md" />
                <div className="rounded-lg overflow-hidden">
                  <div className="grid grid-cols-[2.5rem_1fr_1fr] gap-3 bg-[#dfe3e2] px-3 py-2 text-sm" style={{ color: NAVY }}>
                    <span>No.</span>
                    <span>Name</span>
                    <span>Mobile No.</span>
                  </div>
                  {formData.participants.map((p, i) => (
                    <div key={i} className="grid grid-cols-[2.5rem_1fr_1fr] gap-3 px-3 pt-4 items-end text-sm" style={{ color: NAVY }}>
                      <span>{i + 1}</span>
                      <input
                        aria-label={`Participant ${i + 1} name`}
                        value={p.name}
                        onChange={(e) => setParticipant(i, "name", e.target.value)}
                        className="min-w-0 bg-transparent border-0 border-b-[1.5px] border-[#1d3f7a]/70 px-1 py-1 text-sm text-slate-900 focus:outline-none focus:border-[#16885a]"
                      />
                      <input
                        aria-label={`Participant ${i + 1} mobile`}
                        type="tel"
                        value={p.phone}
                        onChange={(e) => setParticipant(i, "phone", e.target.value)}
                        className="min-w-0 bg-transparent border-0 border-b-[1.5px] border-[#1d3f7a]/70 px-1 py-1 text-sm text-slate-900 focus:outline-none focus:border-[#16885a]"
                      />
                    </div>
                  ))}
                </div>
              </SectionCard>

              {/* E. Contest Participants */}
              <SectionCard letter="E" title="Contest Participants" tone="green">
                <div>
                  <p className="text-sm sm:text-base font-semibold" style={{ color: NAVY }}>
                    Showcase your creativity and stand a chance to win{" "}
                    <em className="font-extrabold">EXCITING PRIZES !</em>
                  </p>
                  <p className="text-sm text-slate-600 mt-0.5">Select one or more contests you wish to participate in.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {CONTESTS.map(({ id, icon: Icon, className }) => {
                    const on = formData.contests.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => toggleContest(id)}
                        className={`${className} rounded-xl px-4 py-4 flex items-center gap-3 text-white text-sm font-bold shadow-md transition-all cursor-pointer ${on ? "ring-4 ring-offset-2 ring-[#1d3f7a]/30 scale-[1.02]" : ""}`}
                      >
                        <span className="w-4 h-4 rounded-[4px] border-2 border-white flex items-center justify-center shrink-0">
                          {on && <Check className="w-3 h-3" strokeWidth={4} />}
                        </span>
                        <Icon className="w-7 h-7 shrink-0" strokeWidth={1.8} />
                        <span className="text-left">{id}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-[1.2fr_1fr] bg-gradient-to-r from-[#d6ead2] to-[#a9d9c4]">
                  <p className="p-4 text-sm text-slate-700 md:border-r-2 border-[#2f9446]/60">
                    Winners will be determined based on social media engagement (Likes, Comments and Shares) on entries
                    featuring the official hashtags.
                  </p>
                  <div className="p-2 space-y-1.5">
                    {HASHTAGS.map((h) => (
                      <div key={h} className="bg-[#9fd5bf]/70 rounded px-3 py-1.5 text-center text-xs sm:text-sm font-extrabold italic whitespace-pre" style={{ color: NAVY }}>
                        {h}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-4 pt-1">
                  <Gift className="w-12 h-12 sm:w-14 sm:h-14 text-[#e3263a] shrink-0" strokeWidth={1.6} />
                  <p className="text-sm sm:text-base text-[#e3263a] leading-snug">
                    Winners will be announced on the <br className="hidden sm:block" />
                    <strong className="italic">OPENING DAY</strong> of the{" "}
                    <strong className="italic">MAW PRESENTS HIMALAYAN GREEN ENERGY EXPO 2027</strong> <br className="hidden sm:block" />
                    and rewarded with <strong className="italic text-lg sm:text-xl">exciting gift vouchers.</strong>
                  </p>
                </div>
              </SectionCard>

              {/* F. Terms & Condition */}
              <SectionCard letter="F" title="Terms & Condition" tone="navy">
                <ol className="list-decimal pl-5 space-y-1.5 text-sm font-semibold" style={{ color: NAVY }}>
                  {TERMS.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ol>
              </SectionCard>

              {/* Schedule timeline (artwork from the printed form) */}
              <Image
                src="/images/ev-rally/schedule-timeline.webp"
                alt="Date: Saturday 9 January 2027 (Poush 25 2083). Route: Bhrikutimandap to Pharping Hydropower Station. Reporting 8:00 AM. Flag-Off 9:00 AM. Carnival 12:15 PM to 4:00 PM at Pharping."
                width={1934}
                height={319}
                sizes="(min-width: 896px) 832px, 100vw"
                className="w-full h-auto mix-blend-multiply"
              />

              {errorMsg && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-center gap-3">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-[#3f9b3a] via-[#2f9446] to-[#16885a] hover:brightness-110 text-white font-extrabold italic text-base tracking-wide shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Submitting…</span>
                  </>
                ) : (
                  <>
                    <span>SUBMIT REGISTRATION</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
              <p className="text-center text-xs text-slate-600">
                Participation is free · <strong className="text-[#b91c1c]">Registration mandatory by 5 Jan 2027</strong>.{" "}
                <a href="/images/attractions/green-drive-carnival.webp" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-800">
                  View the event poster
                </a>
              </p>
            </form>
          )}
        </div>

        <Image
          src="/images/ev-rally/naa-fia-member.webp"
          alt="Nepal Automobiles' Association, member of FIA"
          width={1147}
          height={467}
          className="mt-8 mx-auto w-full max-w-md h-auto rounded-xl shadow-md"
        />
      </div>
    </div>
  );
}
