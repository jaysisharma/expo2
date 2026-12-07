import { withActivityLog } from "@/lib/activityLog";
import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { boothsData } from "@/data/booths";
import { exhibitorsData } from "@/data/exhibitors";
import { speakersData } from "@/data/speakers";
import { attributionFields } from "@/lib/attribution";
import { getAdminSession } from "@/lib/session";
import { clientIp, tooManyRequests } from "@/lib/rateLimit";
import { verifyTurnstile, TURNSTILE_ERROR } from "@/lib/turnstile";

const REG_EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i;
import { findOrder, markOrderPaymentStatus } from "@/lib/orders";

// A stall status set by an admin is a manual decision: stop the automatic payment-deadline
// release, and drop the 72h-hold expiry unless the admin is putting the stall on hold.
function manualStatusClears(status: string | undefined) {
  return {
    reservationExpiresAt: "",
    ...(status !== "72h Hold" ? { holdExpiresAt: "", is72hHold: false } : {}),
  };
}

export const dynamic = "force-dynamic";

const ROOT_ADMIN_DATA_PATH = path.join(process.cwd(), "data", "adminData.json");
const SRC_ADMIN_DATA_PATH = path.join(process.cwd(), "src", "data", "adminData.json");

import {
  getFirebaseRegistrations,
  addFirebaseRegistration,
  toggleFirebaseCheckin,
  deleteFirebaseRegistration,
  getFirebaseBoothOverrides,
  setFirebaseBoothOverride,
  clearAllFirebaseBoothOverrides,
  getFirebaseInquiries,
  addFirebaseInquiry,
  updateFirebaseInquiryStatus,
  deleteFirebaseInquiry,
  getFirebaseSettings,
  updateFirebaseSettings,
  getFirebaseNews,
  saveFirebaseNews,
  getFirebaseCurrentPartners,
  saveFirebaseCurrentPartners,
  getFirebaseSponsorshipHolds,
  setFirebaseSponsorshipHold,
  getFirebaseStallBookings,
} from "@/lib/firebaseDb";
import { pushStallToGoogleSheet } from "@/lib/googleSheetSync";
import { newId } from "@/lib/ids";

// In-memory store for serverless environments (Vercel)
let memoryAdminData: any = null;

async function getAdminData() {
  // Read local file fallback data for merging
  let localData: any = null;
  try {
    const raw = await fs.readFile(ROOT_ADMIN_DATA_PATH, "utf-8");
    localData = JSON.parse(raw);
  } catch {
    try {
      const raw = await fs.readFile(SRC_ADMIN_DATA_PATH, "utf-8");
      localData = JSON.parse(raw);
    } catch {}
  }

  // Always try Firebase Firestore first — it's the persistent source of truth on Vercel
  try {
    const [fbRegs, fbBooths, fbInqs, fbSettings, fbNews, fbPartners, fbSponsorHolds, fbStallBookings] = await Promise.all([
      getFirebaseRegistrations(),
      getFirebaseBoothOverrides(),
      getFirebaseInquiries(),
      getFirebaseSettings(),
      getFirebaseNews(),
      getFirebaseCurrentPartners(),
      getFirebaseSponsorshipHolds(),
      getFirebaseStallBookings(),
    ]);

    // Use Firebase data whenever the connection succeeds (even if arrays are empty)
    if (fbRegs !== null) {
      const defaultSettings = {
        eventName: "Himalayan Green Energy Expo Nepal 2027",
        eventDates: "Magh 3 – 5 · 17–19 Jan 2027",
        venue: "BHRIKUTIMANDAP, KATHMANDU, NEPAL",
        registrationsOpen: true,
        stallBookingsOpen: true,
      };

      const mergedBoothOverrides = {
        ...(localData?.boothOverrides || {}),
        ...(fbBooths || {}),
      };

      const mergedPackageOverrides = {
        ...(localData?.packageOverrides || {}),
        ...(fbSponsorHolds || {}),
      };

      memoryAdminData = {
        registrations: fbRegs || [],
        inquiries: fbInqs || [],
        boothOverrides: mergedBoothOverrides,
        packageOverrides: mergedPackageOverrides,
        stallBookings: fbStallBookings && fbStallBookings.length ? fbStallBookings : localData?.stallBookings || [],
        settings: fbSettings || defaultSettings,
        news: fbNews !== null ? fbNews : [],
        currentPartners: fbPartners !== null ? fbPartners : [],
      };
      return memoryAdminData;
    }
  } catch (e) {
    console.warn("Firebase fetch error, using local fallback", e);
  }

  // Fallback 1: Root data/adminData.json
  try {
    const raw = await fs.readFile(ROOT_ADMIN_DATA_PATH, "utf-8");
    memoryAdminData = JSON.parse(raw);
    if (!memoryAdminData.news) memoryAdminData.news = [];
    if (!memoryAdminData.currentPartners) memoryAdminData.currentPartners = [];
    return memoryAdminData;
  } catch (err) {}

  // Fallback 2: src/data/adminData.json
  try {
    const raw = await fs.readFile(SRC_ADMIN_DATA_PATH, "utf-8");
    memoryAdminData = JSON.parse(raw);
    if (!memoryAdminData.news) memoryAdminData.news = [];
    if (!memoryAdminData.currentPartners) memoryAdminData.currentPartners = [];
    return memoryAdminData;
  } catch (err) {}

  memoryAdminData = {
    registrations: [],
    inquiries: [],
    boothOverrides: {},
    settings: {
      eventName: "Himalayan Green Energy Expo Nepal 2027",
      eventDates: "Magh 3 – 5 · 17–19 Jan 2027",
      venue: "BHRIKUTIMANDAP, KATHMANDU, NEPAL",
      registrationsOpen: true,
      stallBookingsOpen: true,
    },
    news: [],
    currentPartners: [],
  };
  return memoryAdminData;
}

let saveQueue: Promise<void> = Promise.resolve();

async function saveAdminData(data: any) {
  memoryAdminData = data;
  const content = JSON.stringify(data, null, 2);

  saveQueue = saveQueue
    .then(async () => {
      try {
        await fs.mkdir(path.dirname(ROOT_ADMIN_DATA_PATH), { recursive: true });
        await fs.writeFile(ROOT_ADMIN_DATA_PATH, content, "utf-8");
      } catch (err) {}

      try {
        await fs.mkdir(path.dirname(SRC_ADMIN_DATA_PATH), { recursive: true });
        await fs.writeFile(SRC_ADMIN_DATA_PATH, content, "utf-8");
      } catch (err) {}
    })
    .catch(() => {});

  return saveQueue;
}

// What visitors may see of stall / package overrides: availability and display data only.
// Contact details and booking references stay admin-only (a booking ref + email is what
// authorises a receipt upload).
const PUBLIC_BOOTH_FIELDS = [
  "status", "exhibitorName", "boothNumber", "dimensions", "sizeSqM", "isPrime",
  "priceNPR", "priceUSD", "primeChargeNPR", "primeChargeUSD",
  "is72hHold", "holdExpiresAt", "reservationExpiresAt", "updatedAt",
];
// Settings the public pages read. Anything else (e.g. the Google Sheets webhook URL) stays admin-only.
const PUBLIC_SETTINGS_FIELDS = ["currencyRateUSD_NPR", "venue", "registrationsOpen", "stallBookingsOpen", "eventName", "eventDates", "updatedAt", "primeStallSurchargePercent"];
function pick(obj: Record<string, any> | undefined, fields: string[]) {
  const out: Record<string, any> = {};
  for (const f of fields) if (obj && obj[f] !== undefined) out[f] = obj[f];
  return out;
}
const PUBLIC_PACKAGE_FIELDS = ["packageId", "packageName", "status", "is72hHold", "holdExpiresAt", "deleted", "updatedAt"];

function publicOverrides(overrides: Record<string, any> | undefined, fields: string[]) {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(overrides || {})) {
    if (!value || typeof value !== "object") continue;
    const kept: Record<string, any> = {};
    for (const f of fields) if (value[f] !== undefined) kept[f] = value[f];
    out[key] = kept;
  }
  return out;
}

// Pass types the public registration form may create without payment
function publicPassType(requested: unknown) {
  const value = typeof requested === "string" ? requested.trim() : "";
  if (/^Exhibitor Delegate \([^()]{1,80}\)$/.test(value)) return value;
  return "Trade Visitor";
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const scope = url.searchParams.get("scope");
    const isAdmin = !!(await getAdminSession(req));

    if (!isAdmin && scope === "stats") {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const data = await getAdminData();

    // Public pages (news, floor plan, stall booking) only get non-personal data
    if (!isAdmin) {
      return NextResponse.json(
        {
          success: true,
          data: {
            news: data.news || [],
            boothOverrides: publicOverrides(data.boothOverrides, PUBLIC_BOOTH_FIELDS),
            packageOverrides: publicOverrides(data.packageOverrides, PUBLIC_PACKAGE_FIELDS),
            settings: pick(data.settings, PUBLIC_SETTINGS_FIELDS),
            currentPartners: data.currentPartners || [],
          },
        },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    if (scope === "stats") {
      const mergedBooths = boothsData.map((b) => {
        const override = data.boothOverrides?.[b.number];
        return override ? { ...b, ...override } : b;
      });

      const bookedCount = mergedBooths.filter((b) => b.status === "Booked").length;
      const reservedCount = mergedBooths.filter((b) => b.status === "Reserved").length;
      const availableCount = mergedBooths.filter((b) => b.status === "Available").length;
      const totalStalls = mergedBooths.length || 1;

      // Hall breakdowns
      const hallABooths = mergedBooths.filter((b) => b.hall?.includes("A") || b.number.startsWith("A"));
      const hallBBooths = mergedBooths.filter((b) => b.hall?.includes("B") || b.number.startsWith("B"));
      const hallCBooths = mergedBooths.filter((b) => b.hall?.includes("C") || b.number.startsWith("C"));
      const outdoorBooths = mergedBooths.filter((b) => b.hall?.includes("Outdoor") || b.hall?.includes("Special") || b.number.startsWith("H") || b.number.startsWith("F") || b.number.startsWith("OUT"));

      const bookedRevenueUSD = mergedBooths
        .filter((b) => b.status === "Booked")
        .reduce((sum, b) => sum + (b.priceUSD || 2500), 0);

      const reservedRevenueUSD = mergedBooths
        .filter((b) => b.status === "Reserved")
        .reduce((sum, b) => sum + (b.priceUSD || 2500), 0);

      const totalPossibleRevenueUSD = mergedBooths
        .reduce((sum, b) => sum + (b.priceUSD || 2500), 0);

      const exchangeRate = data.settings?.currencyRateUSD_NPR || 134.5;
      const bookedRevenueNPR = bookedRevenueUSD * exchangeRate;

      const totalAllocatedSqM = mergedBooths
        .filter((b) => b.status === "Booked" || b.status === "Reserved")
        .reduce((sum, b) => sum + (b.sizeSqM || 9), 0);

      const totalFloorSqM = mergedBooths.reduce((sum, b) => sum + (b.sizeSqM || 9), 0);

      // Pass type breakdown
      const passTypeCounts: Record<string, number> = {};
      (data.registrations || []).forEach((r: any) => {
        const rawType = r.passType || "Trade Visitor";
        const type = rawType.replace(/\s*\(Free\)/i, "").trim();
        passTypeCounts[type] = (passTypeCounts[type] || 0) + 1;
      });

      const stats = {
        totalStalls,
        bookedStalls: bookedCount,
        reservedStalls: reservedCount,
        availableStalls: availableCount,
        occupancyRate: Math.round(((bookedCount + reservedCount) / totalStalls) * 100),
        bookedPct: Math.round((bookedCount / totalStalls) * 100),
        reservedPct: Math.round((reservedCount / totalStalls) * 100),
        totalAllocatedSqM,
        totalFloorSqM,
        halls: {
          hallA: {
            total: hallABooths.length,
            booked: hallABooths.filter((b) => b.status === "Booked").length,
            reserved: hallABooths.filter((b) => b.status === "Reserved").length,
            available: hallABooths.filter((b) => b.status === "Available").length,
          },
          hallB: {
            total: hallBBooths.length,
            booked: hallBBooths.filter((b) => b.status === "Booked").length,
            reserved: hallBBooths.filter((b) => b.status === "Reserved").length,
            available: hallBBooths.filter((b) => b.status === "Available").length,
          },
          hallC: {
            total: hallCBooths.length,
            booked: hallCBooths.filter((b) => b.status === "Booked").length,
            reserved: hallCBooths.filter((b) => b.status === "Reserved").length,
            available: hallCBooths.filter((b) => b.status === "Available").length,
          },
          outdoor: {
            total: outdoorBooths.length,
            booked: outdoorBooths.filter((b) => b.status === "Booked").length,
            reserved: outdoorBooths.filter((b) => b.status === "Reserved").length,
            available: outdoorBooths.filter((b) => b.status === "Available").length,
          },
        },
        totalRegistrations: data.registrations?.length || 0,
        checkedInAttendees: data.registrations?.filter((r: any) => r.checkedIn).length || 0,
        passTypeCounts,
        totalExhibitors: exhibitorsData.length,
        totalSpeakers: speakersData.length,
        totalNews: data.news?.length ?? 0,
        totalInquiries: data.inquiries?.length || 0,
        newInquiriesCount: data.inquiries?.filter((i: any) => i.status === "New").length || 0,
        inProgressInquiriesCount: data.inquiries?.filter((i: any) => i.status === "In Progress").length || 0,
        resolvedInquiriesCount: data.inquiries?.filter((i: any) => i.status === "Resolved").length || 0,
        estimatedRevenueUSD: bookedRevenueUSD,
        reservedRevenueUSD,
        totalPossibleRevenueUSD,
        estimatedRevenueNPR: bookedRevenueNPR,
        currencyRateUSD_NPR: exchangeRate,
      };

      return NextResponse.json(
        { success: true, stats },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    // Default: return full data with enriched metrics
    const mergedBooths = boothsData.map((b) => {
      const override = data.boothOverrides?.[b.number];
      return override ? { ...b, ...override } : b;
    });

    const bookedCount = mergedBooths.filter((b) => b.status === "Booked").length;
    const reservedCount = mergedBooths.filter((b) => b.status === "Reserved").length;
    const availableCount = mergedBooths.filter((b) => b.status === "Available").length;
    const totalStalls = mergedBooths.length || 1;
    const exchangeRate = data.settings?.currencyRateUSD_NPR || 134.5;
    const bookedRevenueUSD = mergedBooths
      .filter((b) => b.status === "Booked")
      .reduce((sum, b) => sum + (b.priceUSD || 2500), 0);

    const hallABooths = mergedBooths.filter((b) => b.hall?.includes("A") || b.number.startsWith("A"));
    const hallBBooths = mergedBooths.filter((b) => b.hall?.includes("B") || b.number.startsWith("B"));
    const hallCBooths = mergedBooths.filter((b) => b.hall?.includes("C") || b.number.startsWith("C"));
    const outdoorBooths = mergedBooths.filter((b) => b.hall?.includes("Outdoor") || b.hall?.includes("Special") || b.number.startsWith("H") || b.number.startsWith("F") || b.number.startsWith("OUT"));

    return NextResponse.json(
      {
        success: true,
        data,
        metrics: {
          totalStalls,
          bookedCount,
          reservedCount,
          availableCount,
          bookedPct: Math.round((bookedCount / totalStalls) * 100),
          reservedPct: Math.round((reservedCount / totalStalls) * 100),
          occupancyRate: Math.round(((bookedCount + reservedCount) / totalStalls) * 100),
          bookedRevenueUSD,
          bookedRevenueNPR: bookedRevenueUSD * exchangeRate,
          exchangeRate,
          halls: {
            hallA: {
              total: hallABooths.length,
              booked: hallABooths.filter((b) => b.status === "Booked").length,
              reserved: hallABooths.filter((b) => b.status === "Reserved").length,
              available: hallABooths.filter((b) => b.status === "Available").length,
            },
            hallB: {
              total: hallBBooths.length,
              booked: hallBBooths.filter((b) => b.status === "Booked").length,
              reserved: hallBBooths.filter((b) => b.status === "Reserved").length,
              available: hallBBooths.filter((b) => b.status === "Available").length,
            },
            hallC: {
              total: hallCBooths.length,
              booked: hallCBooths.filter((b) => b.status === "Booked").length,
              reserved: hallCBooths.filter((b) => b.status === "Reserved").length,
              available: hallCBooths.filter((b) => b.status === "Available").length,
            },
            outdoor: {
              total: outdoorBooths.length,
              booked: outdoorBooths.filter((b) => b.status === "Booked").length,
              reserved: outdoorBooths.filter((b) => b.status === "Reserved").length,
              available: outdoorBooths.filter((b) => b.status === "Available").length,
            },
          },
          exhibitorsCount: exhibitorsData.length,
          speakersCount: speakersData.length,
          newsCount: data.news?.length ?? 0,
          boothsCount: boothsData.length,
        },
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch admin data" },
      { status: 500 }
    );
  }
}

async function handlePOST(req: Request) {
  try {
    const body = await req.json();
    const { action, payload } = body;
    const isAdmin = !!(await getAdminSession(req));

    // Visitors may only create their own free registration; everything else needs an admin login
    if (!isAdmin && action !== "add_registration") {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const data = await getAdminData();

    switch (action) {
      case "add_registration": {
        // eslint-disable-next-line prefer-const
        let payload = body.payload;
        if (!isAdmin) {
          // Public sign-up: type-check and cap every field, and limit how often one visitor can register
          const p = payload && typeof payload === "object" ? payload : {};
          const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
          const email = str(p.email, 254).toLowerCase();
          const cleaned = {
            name: str(p.name, 120),
            email,
            phone: str(p.phone, 30),
            organization: str(p.organization, 160),
            jobTitle: str(p.jobTitle, 120),
            stallNumber: str(p.stallNumber, 20),
            country: str(p.country, 80),
            passType: str(p.passType, 120),
            interests: Array.isArray(p.interests) ? p.interests.filter((i: unknown) => typeof i === "string").slice(0, 20).map((i: string) => i.slice(0, 80)) : [],
          };
          if (!cleaned.name || !email) {
            return NextResponse.json({ success: false, message: "Name and email are required" }, { status: 400 });
          }
          if (!REG_EMAIL_RE.test(email)) {
            return NextResponse.json({ success: false, message: "Please provide a valid email address" }, { status: 400 });
          }
          if (tooManyRequests(req, "registration", 5, 60 * 60 * 1000, email)) {
            return NextResponse.json(
              { success: false, message: "Too many registrations from this connection or email. Please try again later." },
              { status: 429 }
            );
          }
          if (!(await verifyTurnstile(body.turnstileToken, clientIp(req)))) {
            return NextResponse.json({ success: false, message: TURNSTILE_ERROR, turnstileFailed: true }, { status: 400 });
          }
          payload = cleaned;
        }
        const publicPrefix = String(payload?.passType || "").startsWith("Exhibitor Delegate") ? "HHE27-EX" : "HHE27";
        const newReg = {
          // Visitors can't choose their ID (that would let them overwrite someone else's registration)
          id: isAdmin && payload.id ? payload.id : newId(isAdmin ? "HHE26" : publicPrefix),
          name: payload.name,
          email: payload.email,
          phone: payload.phone,
          organization: payload.organization,
          jobTitle: payload.jobTitle || "",
          stallNumber: payload.stallNumber || "",
          country: payload.country || "Nepal",
          passType: !isAdmin
            ? publicPassType(payload.passType)
            : payload.passType
            ? payload.passType.replace(/\s*\(Free\)/i, "").trim()
            : "Trade Visitor",
          interests: payload.interests || [],
          checkedIn: false,
          registeredAt: new Date().toISOString(),
          ...attributionFields(req),
        };
        data.registrations.unshift(newReg);
        await Promise.all([
          saveAdminData(data),
          addFirebaseRegistration(newReg).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Registration created", data: newReg });
      }

      case "toggle_checkin": {
        const { regId, checkedIn } = payload;
        const reg = data.registrations.find((r: any) => r.id === regId);
        if (reg) {
          reg.checkedIn = checkedIn !== undefined ? checkedIn : !reg.checkedIn;
          await Promise.all([
            saveAdminData(data),
            toggleFirebaseCheckin(regId, reg.checkedIn).catch(() => {}),
          ]);
          return NextResponse.json({ success: true, message: "Check-in updated", data: reg });
        }
        return NextResponse.json({ success: false, message: "Registration not found" }, { status: 404 });
      }

      case "verify_registration_payment": {
        // Admin confirms a QR / bank payment for a paid ticket (Networking Dinner): marks it PAID,
        // which also emails the guest their entry pass (lib/orders markOrderPaymentStatus).
        const { regId } = payload;
        const order = regId ? await findOrder(String(regId)) : null;
        if (!order || order.kind !== "registration") {
          return NextResponse.json({ success: false, message: "Registration not found" }, { status: 404 });
        }
        if (order.record.paymentStatus === "PAID") {
          return NextResponse.json({ success: true, message: "Already marked as paid" });
        }
        await markOrderPaymentStatus(String(regId), "PAID");
        const reg = data.registrations?.find((r: any) => r.id === regId);
        if (reg) {
          Object.assign(reg, { paymentStatus: "PAID", status: "Confirmed", paidAt: new Date().toISOString() });
          await saveAdminData(data);
        }
        return NextResponse.json({ success: true, message: "Payment verified. Entry pass emailed to the guest." });
      }

      case "delete_registration": {
        const { regId } = payload;
        data.registrations = data.registrations.filter((r: any) => r.id !== regId);
        await Promise.all([
          saveAdminData(data),
          deleteFirebaseRegistration(regId).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Registration deleted" });
      }

      case "update_booth": {
        const { boothNumber, status, exhibitorName, priceUSD, priceNPR, isPrime } = payload;
        const parsedUSD = priceUSD !== undefined && priceUSD !== null && !isNaN(Number(priceUSD)) ? Number(priceUSD) : undefined;
        const parsedNPR = priceNPR !== undefined && priceNPR !== null && !isNaN(Number(priceNPR)) ? Number(priceNPR) : undefined;
        const parsedIsPrime = isPrime !== undefined ? Boolean(isPrime) : undefined;

        data.boothOverrides[boothNumber] = {
          ...(data.boothOverrides[boothNumber] || {}),
          status,
          exhibitorName: exhibitorName || "",
          ...(parsedUSD !== undefined ? { priceUSD: parsedUSD } : {}),
          ...(parsedNPR !== undefined ? { priceNPR: parsedNPR } : {}),
          ...(parsedIsPrime !== undefined ? { isPrime: parsedIsPrime } : {}),
          updatedAt: new Date().toISOString(),
        };

        await Promise.all([
          saveAdminData(data),
          setFirebaseBoothOverride(boothNumber, {
            status,
            exhibitorName,
            ...manualStatusClears(status),
            ...(parsedUSD !== undefined ? { priceUSD: parsedUSD } : {}),
            ...(parsedNPR !== undefined ? { priceNPR: parsedNPR } : {}),
            ...(parsedIsPrime !== undefined ? { isPrime: parsedIsPrime } : {}),
          }).catch(() => {}),
        ]);

        // Push update to Google Sheet in background
        pushStallToGoogleSheet({
          stallNo: boothNumber,
          status,
          companyName: exhibitorName,
        }).catch(() => {});

        // Also sync price, status, and isPrime to savedCustomFloorPlan.json
        try {
          const ROOT_FLOOR = path.join(process.cwd(), "data", "savedCustomFloorPlan.json");
          const SRC_FLOOR = path.join(process.cwd(), "src", "data", "savedCustomFloorPlan.json");
          let floorData: any = null;
          try {
            floorData = JSON.parse(await fs.readFile(ROOT_FLOOR, "utf-8"));
          } catch {
            floorData = JSON.parse(await fs.readFile(SRC_FLOOR, "utf-8"));
          }
          if (floorData && Array.isArray(floorData.elements)) {
            let changed = false;
            floorData.elements = floorData.elements.map((el: any) => {
              if (el.number && el.number.trim().toLowerCase() === boothNumber.trim().toLowerCase()) {
                changed = true;
                return {
                  ...el,
                  status: status || el.status,
                  ...(parsedUSD !== undefined ? { priceUSD: parsedUSD } : {}),
                  ...(parsedNPR !== undefined ? { priceNPR: parsedNPR } : {}),
                  ...(parsedIsPrime !== undefined ? { isPrime: parsedIsPrime } : {}),
                };
              }
              return el;
            });
            if (changed) {
              const floorContent = JSON.stringify(floorData, null, 2);
              await fs.writeFile(ROOT_FLOOR, floorContent, "utf-8").catch(() => {});
              await fs.writeFile(SRC_FLOOR, floorContent, "utf-8").catch(() => {});
            }
          }
        } catch (e) {
          console.warn("Failed to sync floor plan files from update_booth:", e);
        }

        return NextResponse.json({ success: true, message: `Booth ${boothNumber} updated`, data: data.boothOverrides[boothNumber] });
      }

      case "reset_all_booths": {
        data.boothOverrides = {};
        memoryAdminData = null;
        await Promise.all([
          saveAdminData(data),
          clearAllFirebaseBoothOverrides().catch((err) => console.error("Firestore reset error:", err)),
        ]);
        return NextResponse.json({ success: true, message: "All stalls reset to Available" });
      }

      case "update_package_hold": {
        const { packageId, status, company, contactPerson, email, phone, holdExpiresAt, stalls } = payload;
        if (!data.packageOverrides) data.packageOverrides = {};
        if (status === "Available" || status === "released" || status === "delete") {
          delete data.packageOverrides[packageId];
          await Promise.all([
            saveAdminData(data),
            setFirebaseSponsorshipHold(packageId, { status: "Available", deleted: true }).catch(() => {}),
          ]);
          return NextResponse.json({ success: true, message: `Package ${packageId} hold released` });
        } else {
          const newHold = {
            status: status || "72h Hold",
            company: company || "",
            contactPerson: contactPerson || "",
            email: email || "",
            phone: phone || "",
            is72hHold: true,
            holdExpiresAt: holdExpiresAt || new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
            stalls: stalls || [],
            updatedAt: new Date().toISOString(),
          };
          data.packageOverrides[packageId] = newHold;
          await Promise.all([
            saveAdminData(data),
            setFirebaseSponsorshipHold(packageId, newHold).catch(() => {}),
          ]);
          return NextResponse.json({ success: true, message: `Package ${packageId} hold updated`, data: newHold });
        }
      }

      case "batch_update_booths": {
        const { boothNumbers, status, exhibitorName, isPrime } = payload;
        for (const num of (boothNumbers || [])) {
          data.boothOverrides[num] = {
            ...(data.boothOverrides[num] || {}),
            status: status !== undefined ? status : data.boothOverrides[num]?.status,
            exhibitorName: exhibitorName !== undefined ? exhibitorName : data.boothOverrides[num]?.exhibitorName,
            ...(isPrime !== undefined ? { isPrime: Boolean(isPrime) } : {}),
            updatedAt: new Date().toISOString(),
          };
          setFirebaseBoothOverride(num, {
            status: data.boothOverrides[num].status,
            exhibitorName: data.boothOverrides[num].exhibitorName,
            ...(status !== undefined ? manualStatusClears(status) : {}),
            ...(isPrime !== undefined ? { isPrime: Boolean(isPrime) } : {}),
          }).catch(() => {});
        }
        await saveAdminData(data);
        return NextResponse.json({ success: true, message: `${boothNumbers?.length || 0} stalls updated` });
      }

      case "update_inquiry_status": {
        const { inquiryId, status } = payload;
        const inq = data.inquiries.find((i: any) => i.id === inquiryId);
        if (inq) {
          inq.status = status;
          await Promise.all([
            saveAdminData(data),
            updateFirebaseInquiryStatus(inquiryId, status).catch(() => {}),
          ]);
          return NextResponse.json({ success: true, message: "Inquiry status updated", data: inq });
        }
        return NextResponse.json({ success: false, message: "Inquiry not found" }, { status: 404 });
      }

      case "delete_inquiry": {
        const { inquiryId } = payload;
        data.inquiries = data.inquiries.filter((i: any) => i.id !== inquiryId);
        await Promise.all([
          saveAdminData(data),
          deleteFirebaseInquiry(inquiryId).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Inquiry deleted" });
      }

      case "clear_inquiries": {
        const oldInqs = [...(data.inquiries || [])];
        data.inquiries = [];
        await Promise.all([
          saveAdminData(data),
          ...oldInqs.map((i: any) => deleteFirebaseInquiry(i.id).catch(() => {})),
        ]);
        return NextResponse.json({ success: true, message: "All inquiries cleared" });
      }

      case "add_inquiry": {
        const newInq = {
          id: `INQ-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
          name: payload.name,
          email: payload.email,
          phone: payload.phone || "",
          company: payload.company || "",
          subject: payload.subject || "General Inquiry",
          message: payload.message,
          stallInterest: payload.stallInterest || "",
          status: "New",
          submittedAt: new Date().toISOString(),
        };
        data.inquiries.unshift(newInq);
        await Promise.all([
          saveAdminData(data),
          addFirebaseInquiry(newInq).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Inquiry logged", data: newInq });
      }

      case "update_settings": {
        data.settings = {
          ...data.settings,
          ...payload,
          updatedAt: new Date().toISOString(),
        };
        await Promise.all([
          saveAdminData(data),
          updateFirebaseSettings(data.settings).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Settings saved", data: data.settings });
      }

      case "add_news": {
        const article = payload.article || payload;
        data.news = data.news || [];
        data.news.unshift(article);
        await Promise.all([
          saveAdminData(data),
          saveFirebaseNews(data.news).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Article created in database", data: article });
      }

      case "update_news": {
        const article = payload.article || payload;
        data.news = (data.news || []).map((a: any) => (a.id === article.id ? article : a));
        await Promise.all([
          saveAdminData(data),
          saveFirebaseNews(data.news).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Article updated in database", data: article });
      }

      case "delete_news": {
        const { id } = payload;
        data.news = (data.news || []).filter((a: any) => a.id !== id);
        await Promise.all([
          saveAdminData(data),
          saveFirebaseNews(data.news).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Article deleted from database" });
      }

      case "delete_multiple_news": {
        const ids = new Set(payload.ids || []);
        data.news = (data.news || []).filter((a: any) => !ids.has(a.id));
        await Promise.all([
          saveAdminData(data),
          saveFirebaseNews(data.news).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: `${ids.size} articles deleted from database`, count: ids.size });
      }

      case "toggle_news_featured": {
        const { id } = payload;
        data.news = (data.news || []).map((a: any) =>
          a.id === id ? { ...a, featured: !a.featured } : a
        );
        await Promise.all([
          saveAdminData(data),
          saveFirebaseNews(data.news).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "Featured status updated in database" });
      }

      case "save_all_news": {
        data.news = payload.news || [];
        await Promise.all([
          saveAdminData(data),
          saveFirebaseNews(data.news).catch(() => {}),
        ]);
        return NextResponse.json({ success: true, message: "News saved to database", count: data.news.length });
      }

      case "save_sponsors": {
        data.sponsors = payload.categories || payload.sponsors || [];
        await saveAdminData(data);
        return NextResponse.json({ success: true, message: "Sponsors saved" });
      }

      case "save_current_partners": {
        data.currentPartners = Array.isArray(payload.partners) ? payload.partners : [];
        await Promise.all([
          saveAdminData(data),
          saveFirebaseCurrentPartners(data.currentPartners).catch(() => {}),
        ]);
        return NextResponse.json({
          success: true,
          message: "2027 Edition partners saved successfully to database",
          count: data.currentPartners.length,
        });
      }

      default:
        return NextResponse.json({ success: false, message: "Invalid action" }, { status: 400 });
    }
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to process admin request" },
      { status: 500 }
    );
  }
}

export const POST = withActivityLog("Admin data", handlePOST);
