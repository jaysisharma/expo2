import { withActivityLog } from "@/lib/activityLog";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import nodemailer from "nodemailer";
import { addFirebaseRegistration } from "@/lib/firebaseDb";
import { attributionFields } from "@/lib/attribution";
import { CONTACT_DETAILS } from "@/data/contactInfo";
import { escapeHtml } from "@/lib/resend";

const ALLOWED_CONTESTS = ["Selfie Contest", "Best Car Decoration", "One-Minute Video"];

export const dynamic = "force-dynamic";

const ROOT_ADMIN_DATA_PATH = path.join(process.cwd(), "data", "adminData.json");
const SRC_ADMIN_DATA_PATH = path.join(process.cwd(), "src", "data", "adminData.json");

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

async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json();

    // Coerce every incoming value to a trimmed, length-capped string.
    const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

    const fullName = str(body.fullName, 120);
    const email = str(body.email, 160);
    const phone = str(body.phone, 40);
    const participationType = str(body.participationType, 40) || "Individual";
    const organization = str(body.organization, 160);
    const address = str(body.address, 240);
    const driverLicenseNumber = str(body.driverLicenseNumber, 60);
    const bloodGroup = str(body.bloodGroup, 5);
    const emergencyContact = str(body.emergencyContact, 160);
    const socialHandle = str(body.socialHandle, 120);
    const vehicleType = str(body.vehicleType, 40);
    const vehicleMakeModel = str(body.vehicleMakeModel, 120);
    const vehicleColour = str(body.vehicleColour, 40);
    const registrationNumber = str(body.registrationNumber, 60);
    const ownerName = str(body.ownerName, 120);
    const validBluebook = body.validBluebook === true;
    const rangeKm = str(String(body.rangeKm ?? ""), 10);
    const totalParticipants = str(String(body.totalParticipants ?? ""), 4) || "1";
    const signature = str(body.signature, 120);
    const participants = (Array.isArray(body.participants) ? body.participants : [])
      .slice(0, 10)
      .map((p: any) => ({ name: str(p?.name, 120), phone: str(p?.phone, 40) }))
      .filter((p: { name: string; phone: string }) => p.name || p.phone);
    const contests = (Array.isArray(body.contests) ? body.contests : [])
      .filter((c: unknown) => ALLOWED_CONTESTS.includes(c as string)) as string[];

    if (!fullName || !email || !phone || !vehicleType || !vehicleMakeModel || !registrationNumber) {
      return NextResponse.json(
        { success: false, message: "Please fill in all required fields (Name, Mobile, Email, Vehicle Brand & Model, Registration No.)." },
        { status: 400 }
      );
    }

    if (body.agreeToTerms !== true || !signature) {
      return NextResponse.json(
        { success: false, message: "Please accept the declaration and sign with your full name." },
        { status: 400 }
      );
    }

    const rallyId = `EVR-${Math.floor(100000 + Math.random() * 900000)}`;

    const rallyRegistration = {
      id: rallyId,
      name: fullName,
      email,
      phone,
      organization: organization || participationType,
      jobTitle: `EV Driver (${vehicleType})`,
      passType: `EV Rally Participant · ${vehicleType}`,
      stallNumber: registrationNumber || "EV-RALLY",
      country: "Nepal",
      interests: ["Green Drive Carnival", vehicleType, vehicleMakeModel, ...contests].filter(Boolean),
      checkedIn: false,
      registeredAt: new Date().toISOString(),
      ...attributionFields(req),
      metadata: {
        category: "ev_rally",
        participationType,
        address,
        driverLicenseNumber,
        bloodGroup,
        emergencyContact,
        socialHandle,
        vehicleType,
        vehicleMakeModel,
        vehicleColour,
        registrationNumber,
        ownerName,
        validBluebook,
        rangeKm,
        totalParticipants,
        participants,
        contests,
        signature,
        declarationAcceptedAt: new Date().toISOString(),
      },
    };

    // 1. Try persisting locally to adminData.json
    try {
      let raw = "";
      try {
        raw = await fs.readFile(ROOT_ADMIN_DATA_PATH, "utf-8");
      } catch {
        try {
          raw = await fs.readFile(SRC_ADMIN_DATA_PATH, "utf-8");
        } catch {}
      }

      if (raw) {
        const data = JSON.parse(raw);
        if (!Array.isArray(data.registrations)) data.registrations = [];
        data.registrations.unshift(rallyRegistration);
        const updated = JSON.stringify(data, null, 2);
        await fs.writeFile(ROOT_ADMIN_DATA_PATH, updated, "utf-8").catch(() => {});
        await fs.writeFile(SRC_ADMIN_DATA_PATH, updated, "utf-8").catch(() => {});
      }
    } catch (fsErr) {
      console.warn("[ev-rally route] Local file write warning:", fsErr);
    }

    // 2. Try Firestore persistence
    try {
      await addFirebaseRegistration(rallyRegistration);
    } catch (fbErr) {
      console.warn("[ev-rally route] Firestore write warning:", fbErr);
    }

    // 3. Send Confirmation Email if SMTP configured
    const transporter = createTransporter();
    if (transporter) {
      const mailOptions = {
        from: `"MAW presents Himalayan Green Energy Expo 2027" <${process.env.SMTP_USER || CONTACT_DETAILS.emails.expo}>`,
        to: email,
        bcc: [CONTACT_DETAILS.emails.expo, CONTACT_DETAILS.emails.eventSolution].filter(Boolean),
        subject: `Confirmed: Green Drive Carnival Registration #${rallyId}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
            <div style="background: linear-gradient(90deg, #3f9b3a, #16885a); padding: 24px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; font-style: italic;">GREEN DRIVE CARNIVAL · REGISTRATION CONFIRMED</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #e7f6ee;">World Heritage to Hydro Heritage · Sub event of MAW presents Himalayan Green Energy Expo 2027</p>
            </div>
            <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
              <p>Dear <strong>${escapeHtml(fullName)}</strong>,</p>
              <p>Thank you for registering for the <strong>Green Drive Carnival</strong>! Your registration ID is <strong style="color: #1d3f7a; font-size: 16px;">#${rallyId}</strong>.</p>

              <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0;">
                <h3 style="margin: 0 0 10px; font-size: 14px; color: #1d3f7a; text-transform: uppercase; letter-spacing: 0.5px;">Your Entry</h3>
                <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
                  <tr><td style="padding: 4px 0; color: #64748b;">Driver / Rider:</td><td style="font-weight: 600; color: #0f172a;">${escapeHtml(fullName)}</td></tr>
                  <tr><td style="padding: 4px 0; color: #64748b;">Vehicle:</td><td style="font-weight: 600; color: #0f172a;">${escapeHtml(vehicleType)} · ${escapeHtml(vehicleMakeModel)}</td></tr>
                  <tr><td style="padding: 4px 0; color: #64748b;">Registration No.:</td><td style="font-weight: 600; color: #0f172a;">${escapeHtml(registrationNumber)}</td></tr>
                  ${contests.length ? `<tr><td style="padding: 4px 0; color: #64748b;">Contests:</td><td style="font-weight: 600; color: #0f172a;">${escapeHtml(contests.join(", "))}</td></tr>` : ""}
                  <tr><td style="padding: 4px 0; color: #64748b;">Date:</td><td style="font-weight: 600; color: #0f172a;">Saturday, 9 January 2027 (Poush 25, 2083)</td></tr>
                  <tr><td style="padding: 4px 0; color: #64748b;">Reporting:</td><td style="font-weight: 600; color: #0f172a;">Bhrikutimandap, Kathmandu · 8:00 AM</td></tr>
                  <tr><td style="padding: 4px 0; color: #64748b;">Flag-Off:</td><td style="font-weight: 600; color: #0f172a;">9:00 AM</td></tr>
                  <tr><td style="padding: 4px 0; color: #64748b;">Route:</td><td style="font-weight: 600; color: #0f172a;">Bhrikutimandap → Pharping Hydropower Station</td></tr>
                  <tr><td style="padding: 4px 0; color: #64748b;">Carnival:</td><td style="font-weight: 600; color: #0f172a;">12:15 – 4:00 PM, Pharping</td></tr>
                </table>
              </div>

              <p><strong>Please remember:</strong></p>
              <ul style="padding-left: 20px; color: #475569;">
                <li>Carry a valid driving licence, bluebook and insurance papers.</li>
                <li>Report at Bhrikutimandap by 8:00 AM with the official sticker and ID.</li>
                <li>Helmets for two-wheelers and seat belts for four-wheelers are mandatory.</li>
                <li>Contest entries must use the official hashtags: #GREENDRIVECARNIVAL #HIMALAYANGREENENERGYEXPO #EV. Winners are announced on the opening day of MAW presents Himalayan Green Energy Expo 2027.</li>
              </ul>

              <p style="margin-top: 24px; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 14px;">
                Jointly organised by IPPAN &amp; Event Solution<br/>
                Hotline: +977-9703606348 | Email: info@himalayanenergyexpo.com
              </p>
            </div>
          </div>
        `,
      };

      await transporter.sendMail(mailOptions).catch((mailErr) => {
        console.warn("[ev-rally route] Email send failed:", mailErr);
      });
    }

    return NextResponse.json({
      success: true,
      rallyId,
      message: "EV Rally registration successfully received!",
    });
  } catch (error: any) {
    console.error("[ev-rally route] Error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Failed to process EV Rally registration." },
      { status: 500 }
    );
  }
}

export const POST = withActivityLog("EV rally registration", handlePOST);
