import { withActivityLog } from "@/lib/activityLog";
import { NextResponse, after } from "next/server";
import { initializeKhaltiPayment } from "@/lib/khalti";
import { logPayment } from "@/lib/paymentLog";
import nodemailer from "nodemailer";
import fs from "fs/promises";
import path from "path";

import { Resend } from "resend";
import {
  setFirebaseSponsorshipHold,
  addFirebaseInquiry,
  getFirebaseFloorPlan,
  saveFirebaseFloorPlan,
  getFirebaseBoothOverrides,
  claimFirebaseBooths,
  setFirebaseBoothOverride,
} from "@/lib/firebaseDb";
import { effectiveStallStatus, findOverride, HOLD_STATUS, isStatusTaken, BOOKING_PAYMENT_MINUTES } from "@/lib/stallAvailability";
import { attributionFields } from "@/lib/attribution";
import { PAYMENT_BANK, PAYMENT_PROOF_CC, PAYMENT_PROOF_EMAIL, PAYMENT_QR_ABSOLUTE_URL } from "@/lib/paymentDetails";

// Secretariat inboxes notified of every new stall hold / booking
const BOOKING_TEAM_EMAILS = [PAYMENT_PROOF_EMAIL, PAYMENT_PROOF_CC];
import { resolveNewOrderId, saveStallBooking } from "@/lib/orders";
import { quoteBookingOnServer } from "@/lib/stallPricingServer";
import { PARTICIPATION_PACKAGES } from "@/data/participationPackages";
import { getFirebaseStallBookings } from "@/lib/firebaseDb";
import { clientIp, tooManyRequests } from "@/lib/rateLimit";
import { verifyTurnstile, TURNSTILE_ERROR } from "@/lib/turnstile";

/** Hours an unpaid bank / SWIFT reservation stays Reserved before it is released (unless a receipt is uploaded). */
const BANK_RESERVATION_HOURS = 72;
/** Minutes a Khalti checkout keeps the stall while the exhibitor pays. */
const KHALTI_RESERVATION_MINUTES = 60;
/** Unpaid bookings one email / phone may have open at once. */
const MAX_OPEN_UNPAID_BOOKINGS = 2;
const OPEN_UNPAID_STATUSES = new Set(["PENDING_PAYMENT", "PENDING_EMAIL_CONFIRMATION", "FREE_HOLD_72H", "PENDING_WIRE", "INITIATED", "UNPAID"]);
const FREE_HOLD_STATUSES = new Set(["FREE_HOLD_72H", "HOLD_EXPIRED"]);
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const dynamic = "force-dynamic";

const ROOT_ADMIN_DATA_PATH = path.join(process.cwd(), "data", "adminData.json");
const SRC_ADMIN_DATA_PATH = path.join(process.cwd(), "src", "data", "adminData.json");
const ROOT_FLOOR_PLAN_PATH = path.join(process.cwd(), "data", "savedCustomFloorPlan.json");
const SRC_FLOOR_PLAN_PATH = path.join(process.cwd(), "src", "data", "savedCustomFloorPlan.json");

/** Stalls the saved floor plan or the admin overrides already mark as booked / reserved / held. */
async function findTakenStalls(stallNumbers: string[]): Promise<string[]> {
  const [overrides, fbFloor] = await Promise.all([
    getFirebaseBoothOverrides().catch(() => null),
    getFirebaseFloorPlan().catch(() => null),
  ]);
  let elements: any[] = Array.isArray(fbFloor?.elements) ? fbFloor.elements : [];
  if (elements.length === 0) {
    for (const p of [ROOT_FLOOR_PLAN_PATH, SRC_FLOOR_PLAN_PATH]) {
      try {
        const local = JSON.parse(await fs.readFile(p, "utf-8"));
        if (Array.isArray(local?.elements)) {
          elements = local.elements;
          break;
        }
      } catch {}
    }
  }
  return stallNumbers.filter((num) => {
    const n = num.trim().toLowerCase();
    const el = elements.find(
      (e: any) => (e.number && e.number.trim().toLowerCase() === n) || (e.id && e.id.trim().toLowerCase() === n)
    );
    const override = findOverride(overrides, num, el?.number, el?.id);
    return isStatusTaken(effectiveStallStatus(override, el?.status));
  });
}

/** Same rule the payment routing below uses: such bookings pay by SWIFT wire. */
function isInternationalRequest(country: string, specialRequirements: string, paymentMethod: string) {
  const c = (country || "").trim().toLowerCase();
  const domestic = c === "" || c.includes("nepal") || c.includes("ktm") || c.includes("kathmandu");
  return !domestic || specialRequirements.toLowerCase().includes("[international exhibitor]") || paymentMethod === "intl_card" || paymentMethod === "card";
}

async function getAdminData() {
  try {
    const raw = await fs.readFile(ROOT_ADMIN_DATA_PATH, "utf-8");
    return JSON.parse(raw);
  } catch {
    try {
      const raw = await fs.readFile(SRC_ADMIN_DATA_PATH, "utf-8");
      return JSON.parse(raw);
    } catch {
      return { registrations: [], inquiries: [], boothOverrides: {}, stallBookings: [] };
    }
  }
}

function createTransporter() {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) return null;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
}

function escapeHtml(str: string): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function sendBookingConfirmationEmail(params: {
  toEmail: string;
  subject: string;
  htmlContent: string;
  textContent: string;
}) {
  const { toEmail, subject, htmlContent, textContent } = params;
  const fromName = process.env.SMTP_FROM_NAME || "MAW presents Himalayan Green Energy Expo 2027";
  const replyTo = "info@eventsolutionnepal.com.np";
  let sent = false;

  // 1. Try Primary SMTP (Nodemailer)
  try {
    const transporter = createTransporter();
    const smtpUser = process.env.SMTP_USER;
    if (transporter && smtpUser) {
      await transporter.sendMail({
        from: `"${fromName}" <${smtpUser}>`,
        to: toEmail,
        replyTo: `"Expo Secretariat" <${replyTo}>`,
        subject,
        text: textContent,
        html: htmlContent,
      });
      sent = true;
      console.log(`[stall-booking] Confirmation email sent via SMTP to ${toEmail}`);
    }
  } catch (err: any) {
    console.warn("[stall-booking] SMTP send failed, attempting Resend fallback:", err?.message || err);
  }

  // 2. Resend Fallback
  if (!sent && process.env.RESEND_API_KEY) {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const rawSender = process.env.RESEND_FROM_EMAIL || "info@himalayanenergyexpo.com";
      const cleanSender = rawSender.includes("<") ? rawSender : `"${fromName}" <${rawSender}>`;
      
      const { error } = await resend.emails.send({
        from: cleanSender,
        to: [toEmail],
        replyTo,
        subject,
        text: textContent,
        html: htmlContent,
      });

      if (error) {
        console.warn("[stall-booking] Resend fallback error:", error.message);
      } else {
        sent = true;
        console.log(`[stall-booking] Confirmation email sent via Resend fallback to ${toEmail}`);
      }
    } catch (rErr: any) {
      console.warn("[stall-booking] Resend exception:", rErr?.message || rErr);
    }
  }

  return sent;
}

async function saveAdminData(data: any) {
  const content = JSON.stringify(data, null, 2);
  try {
    await fs.mkdir(path.dirname(ROOT_ADMIN_DATA_PATH), { recursive: true });
    await fs.writeFile(ROOT_ADMIN_DATA_PATH, content, "utf-8");
  } catch {}
  try {
    await fs.mkdir(path.dirname(SRC_ADMIN_DATA_PATH), { recursive: true });
    await fs.writeFile(SRC_ADMIN_DATA_PATH, content, "utf-8");
  } catch {}
}

async function handlePOST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
    }
    // Public endpoint: every text field is type-checked and length-capped
    const bookingId = body.bookingId;
    const stallNumbers = body.stallNumbers ?? [];
    const contactPerson = clean(body.contactPerson, 120);
    const email = clean(body.email, 254).toLowerCase();
    const phone = clean(body.phone, 30);
    const company = clean(body.company, 160);
    const country = clean(body.country, 80) || "Nepal";
    const fasciaName = clean(body.fasciaName, 120);
    const boothType = clean(body.boothType, 60) || "Shell Scheme";
    const powerOption = clean(body.powerOption, 80) || "Standard 15A Included";
    const industryCategory = clean(body.industryCategory, 120) || "Turbines & Electro-Mechanical";
    const specialRequirements = clean(body.specialRequirements, 1000);
    const paymentMethod = clean(body.paymentMethod, 20) || "khalti"; // 'khalti' | 'bank' | 'book' | 'hold_72h'
    // Package name and perks come from our own package list, never from the browser
    // (they are printed in the official confirmation email)
    const pkgDef = PARTICIPATION_PACKAGES.find((p) => p.id === body.packageId);
    const packageName = pkgDef && pkgDef.type !== "custom" ? pkgDef.name : undefined;
    const packageType = pkgDef ? pkgDef.type : "stall";
    const packagePerks: string[] = pkgDef ? pkgDef.perks : [];

    if (!email || !phone || !stallNumbers || stallNumbers.length === 0) {
      return NextResponse.json(
        { success: false, error: "Missing required booking details" },
        { status: 400 }
      );
    }
    if (!Array.isArray(stallNumbers) || stallNumbers.length > 20 || stallNumbers.some((s: unknown) => typeof s !== "string" || s.length > 20)) {
      return NextResponse.json({ success: false, error: "Invalid stall selection" }, { status: 400 });
    }
    if (!EMAIL_RE.test(email)) {
      return NextResponse.json({ success: false, error: "Please provide a valid email address." }, { status: 400 });
    }
    if (phone.replace(/\D/g, "").length < 7) {
      return NextResponse.json({ success: false, error: "Please provide a valid phone number." }, { status: 400 });
    }
    if (tooManyRequests(req, "stall-booking", 5, 60 * 60 * 1000, email)) {
      return NextResponse.json(
        { success: false, error: "Too many booking attempts. Please wait an hour or contact the secretariat." },
        { status: 429 }
      );
    }
    if (!(await verifyTurnstile(body.turnstileToken, clientIp(req)))) {
      return NextResponse.json({ success: false, error: TURNSTILE_ERROR, turnstileFailed: true }, { status: 400 });
    }

    // The price is recalculated from the admin-configured floor plan / stall prices —
    // amounts sent by the browser are ignored so they can't be lowered.
    let quote;
    try {
      quote = await quoteBookingOnServer(stallNumbers, body.packageId);
    } catch (e: any) {
      return NextResponse.json({ success: false, error: e?.message || "Invalid package selection" }, { status: 400 });
    }
    const isHoldRequest = paymentMethod === "hold_72h" || Boolean(body.isHold72h);
    const amountNPR = isHoldRequest ? 0 : quote.totalWithVatNPR;
    const amountUSD = isHoldRequest ? 0 : quote.totalWithVatUSD;
    if (Number(body.amountNPR) !== amountNPR) {
      console.warn(`[payment/initiate] Client amount ${body.amountNPR} differs from server price ${amountNPR} for ${stallNumbers.join(",")}`);
    }

    const orderId = await resolveNewOrderId(bookingId, "HHE26-STALL");

    const stallListStr = Array.isArray(stallNumbers) ? stallNumbers.join(", ") : String(stallNumbers);
    const primaryName = contactPerson || company || "Exhibitor Applicant";

    // 1. Record booking in local admin store
    const adminData = await getAdminData();
    if (!adminData.stallBookings) {
      adminData.stallBookings = [];
    }

    const isHold72h = paymentMethod === "hold_72h" || Boolean(body.isHold72h);
    // Online "Book" request: stall reserved for BOOKING_PAYMENT_MINUTES while the exhibitor pays
    // and uploads a receipt; it is not confirmed until the team verifies the payment
    // ("email" is the older name for the same flow)
    const isOnlineBooking = !isHold72h && (paymentMethod === "book" || paymentMethod === "email");
    const holdExpiresAt = isHold72h
      ? new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString()
      : undefined;
    // "Book" requests stay Reserved only for the payment window; the stall frees up the moment it
    // passes unless a receipt was uploaded (see lib/stallAvailability and /api/payment/receipt)
    const paymentDueBy = isOnlineBooking
      ? new Date(Date.now() + BOOKING_PAYMENT_MINUTES * 60 * 1000).toISOString()
      : undefined;
    // Bank / SWIFT and Khalti reservations also expire unless paid or a receipt is uploaded,
    // so nobody can lock stalls indefinitely without paying
    const minutesToHold = isHold72h
      ? 0
      : isOnlineBooking
        ? BOOKING_PAYMENT_MINUTES
        : paymentMethod === "khalti" && !isInternationalRequest(country, specialRequirements, paymentMethod)
          ? KHALTI_RESERVATION_MINUTES
          : BANK_RESERVATION_HOURS * 60;
    const reservationExpiresAt = minutesToHold ? new Date(Date.now() + minutesToHold * 60 * 1000).toISOString() : "";

    // One contact can't sit on the floor plan: cap open unpaid bookings, and allow only one free hold
    const phoneDigits = phone.replace(/\D/g, "");
    const sameContact = ((await getFirebaseStallBookings().catch(() => null)) || []).filter(
      (b: any) =>
        String(b.email || "").trim().toLowerCase() === email ||
        (phoneDigits.length >= 7 && String(b.phone || "").replace(/\D/g, "") === phoneDigits)
    );
    if (isHold72h && sameContact.some((b: any) => FREE_HOLD_STATUSES.has(String(b.paymentStatus || "")))) {
      return NextResponse.json(
        { success: false, error: "A 72-hour free hold has already been used for this email or phone. Please book and pay, or contact the secretariat." },
        { status: 409 }
      );
    }
    if (sameContact.filter((b: any) => OPEN_UNPAID_STATUSES.has(String(b.paymentStatus || ""))).length >= MAX_OPEN_UNPAID_BOOKINGS) {
      return NextResponse.json(
        { success: false, error: "You already have unpaid bookings open. Please pay or upload a receipt for them first, or contact the secretariat." },
        { status: 409 }
      );
    }

    // Claim the stalls atomically before recording anything, so a stall that is already
    // booked, reserved or on a live hold can't be taken over by a second booking.
    const knownTaken = await findTakenStalls(stallNumbers);
    const claim = await claimFirebaseBooths(
      stallNumbers,
      {
        status: isHold72h ? HOLD_STATUS : "Reserved",
        exhibitorName: company || contactPerson || "",
        bookingRef: orderId,
        is72hHold: isHold72h,
        holdExpiresAt: holdExpiresAt || "",
        reservationExpiresAt,
      },
      knownTaken
    );
    if (!claim.ok) {
      return NextResponse.json(
        {
          success: false,
          takenStalls: claim.taken,
          error: `Sorry, stall ${claim.taken.join(", ")} ${claim.taken.length > 1 ? "were" : "was"} just booked or held by someone else. Please go back and choose another stall.`,
        },
        { status: 409 }
      );
    }

    const newBookingRecord = {
      id: orderId,
      stalls: stallNumbers,
      packageName: packageName || (specialRequirements?.includes("Package:") ? specialRequirements.split("Package:")[1]?.split("|")[0]?.trim() : undefined),
      packageType: packageType || (packageName ? "sponsor" : "stall"),
      packagePerks,
      amountNPR,
      amountUSD,
      packageTariffNPR: quote.totalWithVatNPR,
      packageTariffUSD: quote.totalWithVatUSD,
      vatNPR: quote.vatNPR,
      vatUSD: quote.vatUSD,
      company: company || contactPerson,
      contactPerson,
      email,
      phone,
      country,
      fasciaName: fasciaName || company,
      boothType,
      powerOption,
      industryCategory,
      specialRequirements,
      paymentMethod,
      is72hHold: isHold72h,
      holdExpiresAt,
      ...(paymentDueBy ? { paymentDueBy } : {}),
      ...(reservationExpiresAt ? { reservationExpiresAt } : {}),
      paymentStatus: isHold72h
        ? "FREE_HOLD_72H"
        : isOnlineBooking
          ? "PENDING_PAYMENT"
          : paymentMethod === "bank"
            ? "PENDING_WIRE"
            : "INITIATED",
      bookingStatus: isHold72h ? "72h Free Hold" : "Reserved",
      createdAt: new Date().toISOString(),
    };

    // Prepend or update
    const existingIdx = adminData.stallBookings.findIndex((b: any) => b.id === orderId);
    if (existingIdx >= 0) {
      adminData.stallBookings[existingIdx] = newBookingRecord;
    } else {
      adminData.stallBookings.unshift(newBookingRecord);
    }
    // Firestore is the persistent store on Vercel (local files are reset on each deploy)
    await saveStallBooking({ ...newBookingRecord, ...attributionFields(req) });

    // 2. Mark package hold if applicable
    const resolvedPackageId = body.packageId || (packageName?.toLowerCase().includes("title") || (stallNumbers.includes("A1") && stallNumbers.includes("A2")) ? "title-sponsor" : undefined);
    if (!adminData.packageOverrides) adminData.packageOverrides = {};
    if (resolvedPackageId && isHold72h) {
      const pkgHoldData = {
        packageId: resolvedPackageId,
        packageName: packageName || "Title Sponsor (1)",
        status: "72h Hold",
        company: company || contactPerson,
        contactPerson,
        email,
        phone,
        bookingRef: orderId,
        is72hHold: true,
        holdExpiresAt,
        stalls: stallNumbers,
        updatedAt: new Date().toISOString(),
      };
      adminData.packageOverrides[resolvedPackageId] = pkgHoldData;
      setFirebaseSponsorshipHold(resolvedPackageId, pkgHoldData).catch(() => {});
    }

    // 3. Mirror the stall claim into the local admin store (Firestore was written by claimFirebaseBooths)
    if (!adminData.boothOverrides) adminData.boothOverrides = {};
    for (const stNum of stallNumbers) {
      const overridePayload = {
        status: isHold72h ? "72h Hold" : "Reserved",
        exhibitorName: company || contactPerson,
        bookingRef: orderId,
        is72hHold: isHold72h,
        holdExpiresAt,
        updatedAt: new Date().toISOString(),
      };
      adminData.boothOverrides[stNum] = overridePayload;
    }

    // 4. Sync stall status directly into floor plan designs (local and Firebase)
    try {
      let floorData: any = null;
      try {
        floorData = JSON.parse(await fs.readFile(ROOT_FLOOR_PLAN_PATH, "utf-8"));
      } catch {
        try {
          floorData = JSON.parse(await fs.readFile(SRC_FLOOR_PLAN_PATH, "utf-8"));
        } catch {}
      }

      if (floorData && Array.isArray(floorData.elements)) {
        let changed = false;
        floorData.elements = floorData.elements.map((el: any) => {
          const matchNum = stallNumbers.find((s: string) =>
            (el.number && el.number.trim().toLowerCase() === s.trim().toLowerCase()) ||
            (el.id && el.id.trim().toLowerCase() === s.trim().toLowerCase())
          );
          if (matchNum) {
            changed = true;
            return {
              ...el,
              status: isHold72h ? "72h Hold" : "Reserved",
              exhibitorName: company || contactPerson,
            };
          }
          return el;
        });

        if (changed) {
          const content = JSON.stringify(floorData, null, 2);
          await fs.writeFile(ROOT_FLOOR_PLAN_PATH, content, "utf-8").catch(() => {});
          await fs.writeFile(SRC_FLOOR_PLAN_PATH, content, "utf-8").catch(() => {});
        }
      }

      getFirebaseFloorPlan().then((fbFloor) => {
        if (fbFloor && Array.isArray(fbFloor.elements)) {
          let fbChanged = false;
          const updatedElements = fbFloor.elements.map((el: any) => {
            const matchNum = stallNumbers.find((s: string) =>
              (el.number && el.number.trim().toLowerCase() === s.trim().toLowerCase()) ||
              (el.id && el.id.trim().toLowerCase() === s.trim().toLowerCase())
            );
            if (matchNum) {
              fbChanged = true;
              return {
                ...el,
                status: isHold72h ? "72h Hold" : "Reserved",
                exhibitorName: company || contactPerson,
              };
            }
            return el;
          });
          if (fbChanged) {
            saveFirebaseFloorPlan({ ...fbFloor, elements: updatedElements }).catch(() => {});
          }
        }
      }).catch(() => {});
    } catch (e) {
      console.warn("[payment/initiate] Failed to sync floor plan files:", e);
    }

    // 5. Log corresponding inquiry for admin leads
    if (!adminData.inquiries) adminData.inquiries = [];
    const uniqueInqSuffix = `${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    const newInquiryPayload = {
      id: `INQ-STALL-${orderId.replace(/[^0-9]/g, "") || "BOOK"}-${uniqueInqSuffix}`,
      name: contactPerson,
      email,
      phone,
      company: company || contactPerson,
      subject: isHold72h
        ? `[72-HOUR FREE HOLD] Reservation [${stallListStr}]`
        : isOnlineBooking
          ? `[ONLINE BOOKING] Reservation [${stallListStr}]`
          : `Stall Reservation [${stallListStr}] - Method: ${paymentMethod.toUpperCase()}`,
      message: `Booking Ref: ${orderId}. Stalls: ${stallListStr}. Fascia: ${fasciaName || company}. ${
        isHold72h
          ? `72-HOUR FREE HOLD (Zero Cost). Expires at: ${holdExpiresAt}.`
          : `Total: NPR ${amountNPR?.toLocaleString()} / USD ${amountUSD?.toLocaleString()}.`
      } Power: ${powerOption}. Notes: ${specialRequirements || "None"}.`,
      stallInterest: stallListStr,
      status: isHold72h ? "72h Hold" : "New",
      submittedAt: new Date().toISOString(),
      ...attributionFields(req),
    };
    adminData.inquiries.unshift(newInquiryPayload);
    addFirebaseInquiry(newInquiryPayload).catch(() => {});

    await saveAdminData(adminData);

    // Send automated email confirmation to exhibitor / sponsor (auto-reply)
    try {
      const isBankTransfer = paymentMethod === "bank";
      const resolvedPackageName = packageName || (specialRequirements?.includes("Package:") ? specialRequirements.split("Package:")[1]?.split("|")[0]?.trim() : undefined);
      const isSponsorTier = Boolean(resolvedPackageName && (packageType === "sponsor" || resolvedPackageName.toLowerCase().includes("sponsor") || resolvedPackageName.toLowerCase().includes("partner") || resolvedPackageName.toLowerCase().includes("supporter")));
      const totalAmountNprNum = quote.totalWithVatNPR;
      const totalAmountUsdNum = quote.totalWithVatUSD;
      const formattedNPR = totalAmountNprNum.toLocaleString();
      const formattedUSD = totalAmountUsdNum.toLocaleString();

      const bookingTypeLabel = isSponsorTier
        ? `Official ${resolvedPackageName} Booking`
        : `Exhibition Stall Reservation [${stallListStr}]`;

      const paymentDetailsHtml = `
              <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 16px 20px; margin: 18px 0; font-size: 13px; line-height: 1.7;">
                <strong style="color: #065f46;">How to Pay</strong><br/><br/>
                <strong>In Nepal (NPR) &ndash; Scan &amp; Pay:</strong> scan this NepalPay / NepalQR code with any Nepali banking or wallet app.<br/>
                <img src="${PAYMENT_QR_ABSOLUTE_URL}" alt="NepalPay QR - ${escapeHtml(PAYMENT_BANK.beneficiary)}" width="200" style="display: block; width: 200px; max-width: 100%; height: auto; margin: 10px 0; border: 1px solid #d1fae5; border-radius: 8px;" /><br/>
                <strong>From Abroad (USD) &ndash; SWIFT Wire:</strong><br/>
                &bull; <strong>Beneficiary:</strong> ${escapeHtml(PAYMENT_BANK.beneficiary)}<br/>
                &bull; <strong>Bank:</strong> ${escapeHtml(PAYMENT_BANK.bankName)}<br/>
                &bull; <strong>Branch:</strong> ${escapeHtml(PAYMENT_BANK.branch)}<br/>
                &bull; <strong>SWIFT / BIC:</strong> ${PAYMENT_BANK.swift}<br/>
                &bull; <strong>Account Number:</strong> ${PAYMENT_BANK.accountNumber}<br/><br/>
                Quote booking reference <code>${escapeHtml(orderId)}</code> in the payment remarks and email your receipt / SWIFT advice to <a href="mailto:${PAYMENT_PROOF_EMAIL}" style="color: #047857; font-weight: 600;">${PAYMENT_PROOF_EMAIL}</a>.
              </div>`;

      const subjectLine = isHold72h
        ? `[72-Hour Free Hold Confirmed] Ref: ${orderId} · ${resolvedPackageName || `Stall ${stallListStr}`} | MAW presents Himalayan Green Energy Expo 2027`
        // Nothing is confirmed until the money is verified, so bank / SWIFT bookings say "payment pending" too
        : `[Booking Received - Payment Pending] Ref: ${orderId} · ${resolvedPackageName || `Stall ${stallListStr}`} | MAW presents Himalayan Green Energy Expo 2027`;

      const perksHtml = Array.isArray(packagePerks) && packagePerks.length > 0
        ? `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
          <div style="font-size: 11px; font-weight: 700; color: #15803d; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px;">
            Included Sponsorship Deliverables &amp; Entitlements:
          </div>
          <ul style="margin: 0; padding-left: 18px; font-size: 12.5px; color: #166534; line-height: 1.65;">
            ${packagePerks.map((p: string) => `<li>${escapeHtml(p)}</li>`).join("")}
          </ul>
        </div>
        `
        : "";

      const emailHtml = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="padding: 30px 15px;">
    <tr>
      <td align="center">
        <table width="100%" max-width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 14px rgba(0,0,0,0.06);">
          <tr>
            <td style="background-color: #04281E; padding: 26px 32px; text-align: left; border-bottom: 3px solid #10b981;">
              <div style="font-size: 11px; font-weight: 700; color: #34d399; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 6px;">
                MAW presents Himalayan Green Energy Expo 2027 &bull; Organizing Secretariat
              </div>
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff;">
                ${escapeHtml(bookingTypeLabel)}
              </h1>
              <p style="margin: 6px 0 0 0; font-size: 13px; color: #a7f3d0;">
                Booking Reference: <code style="background-color: rgba(255,255,255,0.12); padding: 2px 6px; border-radius: 4px; font-family: monospace; color: #ffffff;">${escapeHtml(orderId)}</code>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 26px 32px;">
              <p style="font-size: 15px; color: #0f172a; margin-top: 0; line-height: 1.6;">
                Dear <strong>${escapeHtml(primaryName)}</strong>,
              </p>
              <p style="font-size: 14px; color: #334155; line-height: 1.6;">
                Thank you for choosing to participate in <strong>MAW presents Himalayan Green Energy Expo 2027</strong>. Your reservation has been officially received and registered in our exhibition management system.
              </p>
              
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #10b981; border-radius: 8px; padding: 16px 20px; margin: 18px 0; font-size: 13px; line-height: 1.7;">
                <strong>Reservation Summary:</strong><br/>
                ${resolvedPackageName ? `&bull; <strong>Sponsorship / Package:</strong> <span style="color: #047857; font-weight: 700;">${escapeHtml(resolvedPackageName)}</span><br/>` : ""}
                &bull; <strong>Allocated Space / Stall(s):</strong> <span style="color: #047857; font-weight: 700;">${escapeHtml(stallListStr)}</span><br/>
                &bull; <strong>Company / Organization:</strong> ${escapeHtml(company || primaryName)}<br/>
                &bull; <strong>Fascia Board Name:</strong> ${escapeHtml(fasciaName || company || primaryName)}<br/>
                &bull; <strong>Booth Type:</strong> ${escapeHtml(boothType)}<br/>
                &bull; <strong>Industry Category:</strong> ${escapeHtml(industryCategory)}<br/>
                &bull; <strong>Package Tariff (incl. 13% VAT):</strong> ${
                  isHold72h
                    ? `<span style="color: #047857; font-weight: 700;">NPR 0 / USD $0 (72-Hour Free Hold)</span> &bull; Full package tariff: NPR ${formattedNPR} / USD $${formattedUSD}`
                    : `NPR ${formattedNPR} / USD $${formattedUSD}`
                }<br/>
                &bull; <strong>Payment Method:</strong> ${
                  isHold72h ? "72-HOUR FREE HOLD (NPR 0 Today)" : escapeHtml(paymentMethod.toUpperCase())
                }<br/>
                ${
                  isHold72h && holdExpiresAt
                    ? `&bull; <strong>Hold Expiration Window:</strong> <span style="color: #b45309; font-weight: 700;">72 Hours Exclusivity Lock (Expires: ${new Date(
                        holdExpiresAt
                      ).toLocaleString("en-US", { timeZone: "Asia/Kathmandu" })} NPT)</span><br/>`
                    : ""
                }
                &bull; <strong>Expo Dates:</strong> 17–19 January 2027 (10:00 AM – 6:00 PM)<br/>
                &bull; <strong>Venue:</strong> BHRIKUTIMANDAP, KATHMANDU, NEPAL
              </div>

              ${perksHtml}

              ${
                isHold72h
                  ? `
              <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 16px 20px; margin: 18px 0; font-size: 13px; line-height: 1.7;">
                <strong style="color: #065f46;">72-Hour Free Hold Active (Zero Upfront Cost):</strong><br/>
                Your reservation is held exclusively in your organization&apos;s name for the next 72 hours. No other enterprise can claim this allocation during your hold window. When you are ready to confirm, pay using the details below.
              </div>
              ${paymentDetailsHtml}
              `
                  : isOnlineBooking
                  ? `
              <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 16px 20px; margin: 18px 0; font-size: 13px; line-height: 1.7;">
                <strong style="color: #065f46;">Booking Received - Payment Pending:</strong><br/>
                Your stall(s) are reserved for ${BOOKING_PAYMENT_MINUTES} minutes while you complete payment and upload your receipt on the booking page. The booking is confirmed only after our team verifies your payment. Please quote booking reference <code>${escapeHtml(orderId)}</code> in all correspondence.
              </div>
              ${paymentDetailsHtml}
              `
                  : isBankTransfer
                  ? paymentDetailsHtml
                  : `
              <p style="font-size: 13px; color: #475569; line-height: 1.6;">
                Once your online payment verification is confirmed, your stall status will automatically lock as <strong>Confirmed &amp; Booked</strong> on the interactive floor plan.
              </p>
              `
              }

              <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; margin-top: 20px; font-size: 13px; color: #475569; line-height: 1.6;">
                <strong>Secretariat Contact Details:</strong><br/>
                &bull; Direct Hotlines: +977-9703606348 / 9703606345<br/>
                &bull; WhatsApp Support: +977 9851004985<br/>
                &bull; Landline: 01-5268535, 4169175<br/>
                &bull; Email: <a href="mailto:info@himalayanenergyexpo.com" style="color: #007A5E; text-decoration: none;">info@himalayanenergyexpo.com</a> | <a href="mailto:himalayangreenenergyexpo@gmail.com" style="color: #007A5E; text-decoration: none;">himalayangreenenergyexpo@gmail.com</a> | <a href="mailto:info@eventsolutionnepal.com.np" style="color: #007A5E; text-decoration: none;">info@eventsolutionnepal.com.np</a><br/>
                &bull; Address: IPPAN Secretariat, Jwagal, Lalitpur, Nepal<br/>
                &bull; Website: <a href="https://www.higex.org" style="color: #007A5E; text-decoration: none;">www.higex.org</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `;

      const textFallback = `
${bookingTypeLabel}
MAW presents Himalayan Green Energy Expo 2027
--------------------------------------------------
Dear ${primaryName},

Thank you for choosing to participate in MAW presents Himalayan Green Energy Expo 2027.
Your reservation has been received and registered.

Booking Reference: ${orderId}
${resolvedPackageName ? `Package: ${resolvedPackageName}\n` : ""}Allocated Space / Stalls: ${stallListStr}
Organization: ${company || primaryName}
Fascia Board Name: ${fasciaName || company || primaryName}
Tariff: ${isHold72h ? `NPR 0 Today (72-Hour Free Hold) · Full tariff: NPR ${formattedNPR} / USD $${formattedUSD}` : `NPR ${formattedNPR} / USD $${formattedUSD}`}
Payment Method: ${isHold72h ? "72-HOUR FREE HOLD" : paymentMethod.toUpperCase()}
${isHold72h && holdExpiresAt ? `Hold Expiration: ${holdExpiresAt} (72 Hours)\n` : ""}${paymentDueBy ? `Payment Window: ${BOOKING_PAYMENT_MINUTES} minutes (until ${new Date(paymentDueBy).toUTCString()})\n` : ""}Dates: 17–19 January 2027
Venue: BHRIKUTIMANDAP, KATHMANDU, NEPAL

How to Pay:
- In Nepal (NPR): scan the NepalPay QR at ${PAYMENT_QR_ABSOLUTE_URL} (merchant ${PAYMENT_BANK.beneficiary}, ID ${PAYMENT_BANK.qrMerchantId})
- From abroad (USD): SWIFT wire to ${PAYMENT_BANK.beneficiary}, ${PAYMENT_BANK.bankName}, ${PAYMENT_BANK.branch}, A/C ${PAYMENT_BANK.accountNumber}, SWIFT ${PAYMENT_BANK.swift}
- Quote ${orderId} in the payment remarks and email the receipt / SWIFT advice to ${PAYMENT_PROOF_EMAIL}

Secretariat Contacts:
Hotlines: +977-9703606348 / 9703606345
WhatsApp: +977 9851004985
Emails: info@himalayanenergyexpo.com | himalayangreenenergyexpo@gmail.com | info@eventsolutionnepal.com.np
Website: https://www.higex.org
      `.trim();

      // Trigger asynchronous background sending
      // Notify the secretariat directly, so a new reservation never depends on the
      // exhibitor pressing Send in their email app.
      const kindLabel = isHold72h ? "72-HOUR HOLD" : isOnlineBooking ? "BOOKING REQUEST" : `RESERVATION (${String(paymentMethod).toUpperCase()})`;
      const teamRows: [string, string][] = [
        ["Reference", orderId],
        ["Type", kindLabel],
        ...(resolvedPackageName ? [["Package", resolvedPackageName] as [string, string]] : []),
        ["Stalls", stallListStr],
        ["Tariff (incl. VAT)", `NPR ${formattedNPR} / USD $${formattedUSD}`],
        ...(isHold72h && holdExpiresAt ? [["Hold expires", new Date(holdExpiresAt).toUTCString()] as [string, string]] : []),
        ...(paymentDueBy ? [["Payment window ends", `${new Date(paymentDueBy).toUTCString()} (${BOOKING_PAYMENT_MINUTES} min; released automatically unless a receipt is uploaded)`] as [string, string]] : []),
        ["Company", company || "-"],
        ["Contact person", contactPerson || "-"],
        ["Email", email],
        ["Phone", phone],
        ["Country", country || "-"],
        ["Industry", industryCategory || "-"],
        ["Fascia name", fasciaName || company || "-"],
        ["Notes", specialRequirements || "-"],
      ];
      const teamHtml = `
        <div style="font-family: Arial, sans-serif; color: #0f172a; max-width: 620px;">
          <h2 style="margin: 0 0 6px; font-size: 18px;">New stall ${isHold72h ? "hold" : "booking"}: ${escapeHtml(stallListStr)}</h2>
          <p style="margin: 0 0 14px; font-size: 13px; color: #475569;">Submitted on the website. It is saved in the admin panel under Stall Bookings.</p>
          <table style="border-collapse: collapse; font-size: 13px; width: 100%;">
            ${teamRows
              .map(
                ([k, v]) =>
                  `<tr><td style="padding: 6px 10px; border: 1px solid #e2e8f0; background: #f8fafc; font-weight: 600; white-space: nowrap;">${escapeHtml(k)}</td><td style="padding: 6px 10px; border: 1px solid #e2e8f0;">${escapeHtml(String(v))}</td></tr>`
              )
              .join("")}
          </table>
          <p style="margin: 14px 0 0; font-size: 13px;"><a href="mailto:${escapeHtml(email)}?subject=${encodeURIComponent(`Re: Stall ${stallListStr} - Ref ${orderId}`)}" style="color: #047857; font-weight: 600;">Reply to ${escapeHtml(contactPerson || email)}</a></p>
        </div>`;
      const teamText = teamRows.map(([k, v]) => `${k}: ${v}`).join("\n");

      // after(): finish sending once the response is out, without Vercel cutting it off.
      // "Book" is not confirmed at this point, so no emails yet: the exhibitor and the team
      // are emailed when the receipt is uploaded (/api/payment/receipt).
      // Khalti: the exhibitor is on their way to pay and may cancel, so they get no email yet;
      // the team is told a checkout started (a completed payment marks the stalls Booked).
      const isKhaltiCheckout = !isHold72h && paymentMethod === "khalti" && !isInternationalRequest(country, specialRequirements, paymentMethod);
      if (!isOnlineBooking) after(async () => {
        await Promise.all([
          ...(isKhaltiCheckout
            ? []
            : [
                sendBookingConfirmationEmail({
                  toEmail: email,
                  subject: subjectLine,
                  htmlContent: emailHtml,
                  textContent: textFallback,
                }).catch((err) => console.warn("[stall-booking] Exhibitor email error:", err)),
              ]),
          ...BOOKING_TEAM_EMAILS.map((to) =>
            sendBookingConfirmationEmail({
              toEmail: to,
              subject: `[${isHold72h ? "New Hold" : isKhaltiCheckout ? "Khalti Checkout Started" : "New Booking - Payment Pending"}] Stall ${stallListStr} - ${company || contactPerson} (Ref ${orderId})`,
              htmlContent: teamHtml,
              textContent: teamText,
            }).catch((err) => console.warn("[stall-booking] Team notification error:", err))
          ),
        ]);
      });
    } catch (e) {
      console.warn("[stall-booking] Email setup skipped:", e);
    }

    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const protocol = req.headers.get("x-forwarded-proto") || (host?.includes("localhost") ? "http" : "https");
    const origin = req.headers.get("origin");
    const baseUrl =
      origin ||
      (host ? `${protocol}://${host}` : null) ||
      process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://www.higex.org");

    // Email booking request: recorded above, the exhibitor confirms by sending the composed email
    if (isOnlineBooking) {
      return NextResponse.json({
        success: true,
        bookingId: orderId,
        paymentMethod: "book",
        paymentDueBy,
        paymentWindowMinutes: BOOKING_PAYMENT_MINUTES,
        message: "Stall reserved while you complete payment.",
      });
    }

    // 2. Handle 72-Hour Free Hold Routing (Zero Cost)
    if (isHold72h) {
      return NextResponse.json({
        success: true,
        bookingId: orderId,
        paymentMethod: "hold_72h",
        isHold72h: true,
        holdExpiresAt,
        message: "72-Hour Free Hold secured successfully at zero cost.",
        redirectUrl: `/payment/success?id=${encodeURIComponent(
          orderId
        )}&gateway=hold_72h&stalls=${encodeURIComponent(
          stallListStr
        )}&amount=0&hold=72h`,
      });
    }

    const cleanCountry = (country || "").trim().toLowerCase();
    const isDomestic =
      cleanCountry === "nepal" ||
      cleanCountry === "" ||
      cleanCountry.includes("nepal") ||
      cleanCountry.includes("ktm") ||
      cleanCountry.includes("kathmandu");

    const isInternational =
      (!isDomestic && cleanCountry !== "") ||
      (specialRequirements && specialRequirements.toLowerCase().includes("[international exhibitor]")) ||
      paymentMethod === "intl_card" ||
      paymentMethod === "card";

    // International exhibitors are strictly routed to SWIFT bank transfer / USD pro-forma invoice
    // (No international card gateway: SWIFT wire is the payment method for USD.)
    const effectivePaymentMethod = isInternational ? "bank" : paymentMethod;

    // 3. Handle Payment Method Routing
    if (isInternational || effectivePaymentMethod === "bank") {
      const finalAmount = isInternational ? (amountUSD || 1350) : (amountNPR || 875000);
      const currency = isInternational ? "USD" : "NPR";
      return NextResponse.json({
        success: true,
        bookingId: orderId,
        paymentMethod: "bank",
        message: isInternational
          ? "International stall reservation registered. USD SWIFT pro-forma invoice issued."
          : "Provisional booking confirmed with Bank Transfer / Invoice.",
        redirectUrl: `/payment/success?id=${encodeURIComponent(
          orderId
        )}&gateway=bank&stalls=${encodeURIComponent(
          stallListStr
        )}&amount=${encodeURIComponent(String(finalAmount))}&currency=${currency}`,
      });
    }

    if (effectivePaymentMethod === "khalti") {
      try {
        const returnUrl = `${baseUrl}/api/payment/callback?order_id=${encodeURIComponent(
          orderId
        )}&stalls=${encodeURIComponent(stallListStr)}`;

        const khaltiResponse = await initializeKhaltiPayment({
          return_url: returnUrl,
          website_url: baseUrl,
          amount: Math.round(amountNPR * 100), // Rs to Paisa
          purchase_order_id: orderId,
          purchase_order_name: `Stall Booking (${stallListStr}) - Expo 2027`,
          customer_info: {
            name: primaryName,
            email,
            phone,
          },
        });

        // Remember which Khalti checkout belongs to this booking (checked in the callback)
        await saveStallBooking({ id: orderId, khaltiPidx: khaltiResponse.pidx });
        await logPayment("checkout_started", orderId, `Stall ${stallListStr}, NPR ${amountNPR}`);
        return NextResponse.json({
          success: true,
          bookingId: orderId,
          paymentMethod: "khalti",
          paymentUrl: khaltiResponse.payment_url,
          pidx: khaltiResponse.pidx,
        });
      } catch (err: any) {
        console.error("Khalti initialization error:", err);
        await logPayment("checkout_failed", orderId, String(err?.message || err));
        // The checkout never started: give the stalls back straight away and mark the booking failed
        await Promise.all(
          stallNumbers.map((num: string) =>
            setFirebaseBoothOverride(num, {
              status: "Available",
              exhibitorName: "",
              bookingRef: "",
              is72hHold: false,
              holdExpiresAt: "",
              reservationExpiresAt: "",
            }).catch(() => {})
          )
        );
        await saveStallBooking({ id: orderId, paymentStatus: "FAILED", bookingStatus: "Khalti checkout failed" }).catch(() => {});
        return NextResponse.json(
          {
            success: false,
            error: err.message || "Failed to initialize Khalti payment gateway.",
          },
          { status: 500 }
        );
      }
    }

    // Default Fallback
    return NextResponse.json({
      success: true,
      bookingId: orderId,
      paymentMethod: "bank",
      message: "Provisional booking confirmed with Bank Transfer / Invoice.",
      redirectUrl: `/payment/success?id=${encodeURIComponent(
        orderId
      )}&gateway=bank&stalls=${encodeURIComponent(
        stallListStr
      )}&amount=${encodeURIComponent(String(amountNPR))}`,
    });
  } catch (error: any) {
    console.error("Payment initiate error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal server error" },
      { status: 500 }
    );
  }
}

export const POST = withActivityLog("Stall booking", handlePOST);
