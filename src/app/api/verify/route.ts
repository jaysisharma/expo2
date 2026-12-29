import { withActivityLog } from "@/lib/activityLog";
import { NextRequest, NextResponse } from "next/server";
import { getStaffOrAdminSession } from "@/lib/session";
import { tooManyRequests } from "@/lib/rateLimit";
import fs from "fs";
import path from "path";
import { getFirebaseRegistrationById, toggleFirebaseCheckin } from "@/lib/firebaseDb";
import { findRegistrationByKey } from "@/lib/registrationCache";
import { isPaidTicketOrder } from "@/lib/orders";
import {
  decryptPassToken,
  generateSecurityChecksum,
  encryptPassToken,
} from "@/lib/passSecurity";

export const dynamic = "force-dynamic";

const ROOT_ADMIN_DATA_PATH = path.join(process.cwd(), "data", "adminData.json");
const SRC_ADMIN_DATA_PATH = path.join(process.cwd(), "src", "data", "adminData.json");

function readLocalAdminData(): any {
  try {
    if (fs.existsSync(ROOT_ADMIN_DATA_PATH)) {
      return JSON.parse(fs.readFileSync(ROOT_ADMIN_DATA_PATH, "utf-8"));
    }
  } catch (e) {}

  try {
    if (fs.existsSync(SRC_ADMIN_DATA_PATH)) {
      return JSON.parse(fs.readFileSync(SRC_ADMIN_DATA_PATH, "utf-8"));
    }
  } catch (e) {}

  return null;
}

function saveLocalAdminData(data: any) {
  try {
    if (fs.existsSync(path.dirname(ROOT_ADMIN_DATA_PATH))) {
      fs.writeFileSync(ROOT_ADMIN_DATA_PATH, JSON.stringify(data, null, 2), "utf-8");
    }
    if (fs.existsSync(SRC_ADMIN_DATA_PATH)) {
      fs.writeFileSync(SRC_ADMIN_DATA_PATH, JSON.stringify(data, null, 2), "utf-8");
    }
  } catch (e) {
    console.warn("[verify API] Could not write local adminData.json:", e);
  }
}

// Fields anyone holding a pass ID may see. Contact details, receipts and payment data
// are only returned to logged-in gate staff / admins.
const PUBLIC_FIELDS = ["id", "name", "organization", "jobTitle", "stallNumber", "passType", "role", "country", "checkedIn", "registeredAt"];

function publicView(attendee: any) {
  const out: Record<string, any> = {};
  for (const k of PUBLIC_FIELDS) if (attendee[k] !== undefined) out[k] = attendee[k];
  return out;
}

export async function GET(req: NextRequest) {
  try {
    if (tooManyRequests(req, "verify", 30, 60 * 1000)) {
      return NextResponse.json({ success: false, message: "Too many lookups. Please wait a minute." }, { status: 429 });
    }

    const { searchParams } = new URL(req.url);
    const token = searchParams.get("token")?.trim() || "";
    let id = searchParams.get("id")?.trim() || "";
    let tokenIssuedAt: number | undefined;

    // 1. A pass token must decrypt with our key; it only tells us which record to look up
    if (token) {
      const decrypted = decryptPassToken(token);
      if (!decrypted) {
        return NextResponse.json(
          {
            success: false,
            message: "Cryptographic verification failed. This pass token is forged, tampered with, or expired.",
            tampered: true,
          },
          { status: 403 }
        );
      }
      tokenIssuedAt = decrypted.iat;
      id = decrypted.id || id;
    }

    if (!id || !/^[A-Za-z0-9-]{4,40}$/.test(id)) {
      return NextResponse.json({ success: false, message: "No valid accreditation ID or security token provided." }, { status: 400 });
    }

    // 2. A pass is only valid if its registration exists. Nothing is ever built from URL parameters.
    let attendee: any = null;
    let lookupFailed = false;
    try {
      const match = await findRegistrationByKey(id);
      // This page is public: only an exact pass ID may match, never an email or phone number
      attendee = match && String(match.id).toLowerCase() === id.toLowerCase() ? match : null;
    } catch (err) {
      lookupFailed = true;
      console.warn("[verify API] Firestore lookup failed:", err);
    }
    if (!attendee) {
      const localData = readLocalAdminData();
      attendee = localData?.registrations?.find((r: any) => r.id && r.id.toLowerCase() === id.toLowerCase()) || null;
    }
    if (!attendee && lookupFailed) {
      return NextResponse.json(
        { success: false, message: "Can't reach the database, so this pass could not be checked. Please try again." },
        { status: 503 }
      );
    }
    if (!attendee) {
      return NextResponse.json(
        { success: false, notFound: true, message: "No registration with this pass ID. Do not admit; send to the registration desk." },
        { status: 404 }
      );
    }

    // A paid ticket (Networking Dinner) is not a valid pass until its payment is verified
    if (isPaidTicketOrder(attendee) && attendee.paymentStatus !== "PAID") {
      return NextResponse.json(
        {
          success: false,
          paymentPending: true,
          message: "This ticket's payment has not been verified yet, so it is not a valid pass. Please contact the registration desk.",
        },
        { status: 402 }
      );
    }

    const isStaff = !!(await getStaffOrAdminSession(req));
    const securityChecksum = generateSecurityChecksum(attendee.id);
    // Only a pass holder (who already has the token) or staff get a token back
    const secureToken =
      token ||
      (isStaff
        ? encryptPassToken({
            id: attendee.id,
            name: attendee.name,
            organization: attendee.organization,
            jobTitle: attendee.jobTitle,
            stallNumber: attendee.stallNumber,
            email: attendee.email,
            phone: attendee.phone,
            passType: attendee.passType,
            role: attendee.role,
            iat: Date.now(),
          })
        : undefined);

    return NextResponse.json(
      {
        success: true,
        source: "database",
        attendee: {
          ...(isStaff ? attendee : publicView(attendee)),
          securityChecksum,
          ...(secureToken ? { secureToken } : {}),
          tokenVerified: Boolean(token),
        },
        antiCounterfeit: {
          verified: true,
          algorithm: "AES-256-GCM / HMAC-SHA256",
          checksum: securityChecksum,
          issuedAt: tokenIssuedAt ? new Date(tokenIssuedAt).toISOString() : attendee.registeredAt,
          alreadyCheckedIn: Boolean(attendee.checkedIn),
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("[verify API] Error:", error);
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 });
  }
}

async function handlePOST(req: NextRequest) {
  try {
    // Only authorized staff or admin can mark check-ins
    if (!(await getStaffOrAdminSession(req))) {
      return NextResponse.json(
        { success: false, message: "Unauthorized. Only verified staff can check in attendees." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { id, checkedIn } = body;

    if (!id) {
      return NextResponse.json({ success: false, message: "Missing id" }, { status: 400 });
    }

    const newStatus = checkedIn !== undefined ? Boolean(checkedIn) : true;

    // Don't admit an unpaid Networking Dinner ticket
    if (newStatus) {
      const reg = await getFirebaseRegistrationById(id).catch(() => null);
      if (reg && isPaidTicketOrder(reg) && reg.paymentStatus !== "PAID") {
        return NextResponse.json(
          { success: false, paymentPending: true, message: "Payment not verified for this ticket. Do not admit." },
          { status: 402 }
        );
      }
    }

    // Update in local file
    const localData = readLocalAdminData();
    let updated = false;
    if (localData?.registrations) {
      const reg = localData.registrations.find((r: any) => r.id?.toLowerCase() === id.toLowerCase());
      if (reg) {
        reg.checkedIn = newStatus;
        reg.checkedInAt = newStatus ? new Date().toISOString() : null;
        saveLocalAdminData(localData);
        updated = true;
      }
    }

    // Update in Firebase
    await toggleFirebaseCheckin(id, newStatus).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Attendee ${newStatus ? "checked in" : "check-in reverted"} successfully.`,
      checkedIn: newStatus,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update checkin" },
      { status: 500 }
    );
  }
}

export const POST = withActivityLog("Pass verification", handlePOST);
