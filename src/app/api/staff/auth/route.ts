import { withActivityLog } from "@/lib/activityLog";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import {
  STAFF_COOKIE,
  getStaffOrAdminSession,
  isAuthConfigured,
  sessionCookieOptions,
  signSession,
  tooManyLoginAttempts,
} from "@/lib/session";
import { verifyPassword } from "@/lib/passwords";
import { getFirebaseAdminAccounts } from "@/lib/firebaseDb";

export const dynamic = "force-dynamic";

const ADMIN_STORE_PATH = path.join(process.cwd(), "data", "adminUsers.json");

// Gate passcode and staff passwords come only from the environment — no defaults.
const MIN_GATE_PASSCODE_LENGTH = 10;
const normalizePasscode = (v: unknown) => (typeof v === "string" ? v.replace(/[\s-]/g, "").toUpperCase() : "");
if (process.env.STAFF_PASSCODE && normalizePasscode(process.env.STAFF_PASSCODE).length < MIN_GATE_PASSCODE_LENGTH) {
  console.error(`[staff-auth] STAFF_PASSCODE is shorter than ${MIN_GATE_PASSCODE_LENGTH} characters, so gate passcode login is disabled.`);
}

function envSecret(name: string) {
  const value = (process.env[name] || "").trim();
  return value.length >= 6 ? value : null;
}

const DEFAULT_STAFF_ACCOUNTS: Record<string, { passEnv: string; name: string; role: string; gate: string }> = {
  "staff@hydroexpo.org.np": { passEnv: "STAFF_PASSWORD", name: "MAW presents HIGEX Gate Marshall", role: "Check-in Staff", gate: "Main Gate (Hall A)" },
  staff: { passEnv: "STAFF_PASSWORD", name: "Expo Check-in Staff", role: "Check-in Staff", gate: "Registration Desk 1" },
  admin: { passEnv: "ADMIN_PASSWORD", name: "Expo Administrator", role: "Super Admin", gate: "Executive Desk" },
  "admin@hydroexpo.org.np": { passEnv: "ADMIN_PASSWORD", name: "MAW presents HIGEX Admin", role: "Super Admin", gate: "Executive Desk" },
};

// GET: Check active staff session (an admin session also grants staff access)
export async function GET(req: NextRequest) {
  const session = await getStaffOrAdminSession(req);
  if (!session) return NextResponse.json({ authenticated: false, staff: null });
  return NextResponse.json({
    authenticated: true,
    staff: {
      email: session.email,
      name: session.name,
      role: session.role,
      gate: session.gate || "VIP / Admin Gate",
    },
  });
}

// POST: Staff Login (Supports email/password OR Gate Access Passcode)
async function handlePOST(req: NextRequest) {
  try {
    if (!isAuthConfigured()) {
      return NextResponse.json(
        { success: false, message: "Staff login is not configured on the server (AUTH_SECRET missing)." },
        { status: 503 }
      );
    }
    if (tooManyLoginAttempts(req)) {
      return NextResponse.json(
        { success: false, message: "Too many login attempts. Please wait 15 minutes and try again." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { email, password, passcode, gate = "Main Entrance Hall A" } = body;

    let matchedStaff: { name: string; role: string; gate: string; email: string } | null = null;

    // 1. Check quick gate passcode (STAFF_PASSCODE env). Case, spaces and dashes are ignored so
    //    "K7QX-9M2P-DA4R" and "k7qx9m2pda4r" both work. Disabled if the passcode is weaker than 10 characters.
    const gatePasscode = normalizePasscode(process.env.STAFF_PASSCODE);
    if (typeof passcode === "string" && gatePasscode.length >= MIN_GATE_PASSCODE_LENGTH && verifyPassword(gatePasscode, normalizePasscode(passcode)).valid) {
      matchedStaff = {
        email: "gate.staff@hydroexpo.org.np",
        name: "Gate Marshal",
        role: "Check-in Staff",
        gate: gate || "Main Entrance",
      };
    }

    // 2. Check email/password against default staff and admin users
    if (!matchedStaff && email && password) {
      const normalizedEmail = email.trim().toLowerCase();
      const defaultAccount = DEFAULT_STAFF_ACCOUNTS[normalizedEmail];

      const defaultPass = defaultAccount ? envSecret(defaultAccount.passEnv) : null;
      if (defaultAccount && defaultPass && verifyPassword(defaultPass, password).valid) {
        matchedStaff = {
          email: normalizedEmail,
          name: defaultAccount.name,
          role: defaultAccount.role,
          gate: defaultAccount.gate,
        };
      } else {
        // Also check admin accounts (Firestore + adminUsers.json)
        try {
          const fbUsers = await getFirebaseAdminAccounts();
          let adminAcct = fbUsers?.[normalizedEmail];
          if (!adminAcct) {
            const raw = await fs.readFile(ADMIN_STORE_PATH, "utf-8");
            adminAcct = JSON.parse(raw)[normalizedEmail];
          }
          if (adminAcct && verifyPassword(adminAcct.pass, password).valid) {
            matchedStaff = {
              email: normalizedEmail,
              name: adminAcct.name || "Expo Administrator",
              role: adminAcct.role || "Super Admin",
              gate: gate || "Main Entrance",
            };
          }
        } catch {}
      }
    }

    if (!matchedStaff) {
      return NextResponse.json(
        { success: false, message: "Invalid staff credentials or gate passcode." },
        { status: 401 }
      );
    }

    const token = await signSession({ kind: "staff", ...matchedStaff });

    const response = NextResponse.json({
      success: true,
      message: `Welcome, ${matchedStaff.name}`,
      staff: matchedStaff,
    });

    response.cookies.set(STAFF_COOKIE, token, sessionCookieOptions);

    return response;
  } catch (error) {
    console.error("Staff auth error:", error);
    return NextResponse.json({ success: false, message: "Internal server error." }, { status: 500 });
  }
}

// DELETE: Staff Logout
async function handleDELETE() {
  const response = NextResponse.json({ success: true, message: "Staff logged out." });
  response.cookies.delete(STAFF_COOKIE);
  return response;
}

export const POST = withActivityLog("Staff sign-in", handlePOST);
export const DELETE = withActivityLog("Staff sign-out", handleDELETE);
