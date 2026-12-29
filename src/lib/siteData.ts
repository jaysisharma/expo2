// Server-only. The non-personal data public pages need (news, stall availability, partners,
// a few settings). It never touches registrations, inquiries or bookings, and uses the stored
// copy (lib/dbCache) so that visitor traffic doesn't turn into database reads. It never writes to the database.
import "server-only";
import fs from "fs/promises";
import path from "path";
import { readContent } from "@/lib/dbCache";

const RETRY_AFTER_FAILURE_MS = 15_000;

// Contact details and booking references stay admin-only (a booking ref + email is what
// authorises a receipt upload).
const PUBLIC_BOOTH_FIELDS = [
  "status", "exhibitorName", "boothNumber", "dimensions", "sizeSqM", "isPrime",
  "priceNPR", "priceUSD", "primeChargeNPR", "primeChargeUSD",
  "is72hHold", "holdExpiresAt", "reservationExpiresAt", "updatedAt",
];
// Settings the public pages read. Anything else (e.g. the Google Sheets webhook URL) stays admin-only.
const PUBLIC_SETTINGS_FIELDS = ["currencyRateUSD_NPR", "venue", "registrationsOpen", "stallBookingsOpen", "eventName", "eventDates", "updatedAt", "primeStallSurchargePercent"];
const PUBLIC_PACKAGE_FIELDS = ["packageId", "packageName", "status", "is72hHold", "holdExpiresAt", "deleted", "updatedAt"];

function pick(obj: Record<string, any> | undefined | null, fields: string[]) {
  const out: Record<string, any> = {};
  for (const f of fields) if (obj && obj[f] !== undefined) out[f] = obj[f];
  return out;
}

function publicOverrides(overrides: Record<string, any> | undefined, fields: string[]) {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(overrides || {})) out[key] = pick(value, fields);
  return out;
}

async function readLocalData(): Promise<any> {
  for (const file of ["data/adminData.json", "src/data/adminData.json"]) {
    try {
      return JSON.parse(await fs.readFile(path.join(process.cwd(), file), "utf-8"));
    } catch {}
  }
  return null;
}

async function load(previous: any) {
  const [local, content] = await Promise.all([readLocalData(), readContent().catch(() => null)]);
  const booths = content?.booths ?? null;
  const holds = content?.holds ?? null;
  const settings = content?.settings ?? null;
  const news = content?.news ?? null;
  const partners = content?.partners ?? null;
  const failed = booths === null || holds === null;
  // If a read fails, keep showing the last good value rather than an empty page
  return {
    failed,
    data: {
      news: news ?? previous?.news ?? local?.news ?? [],
      boothOverrides:
        booths === null && previous
          ? previous.boothOverrides
          : publicOverrides({ ...(local?.boothOverrides || {}), ...(booths || {}) }, PUBLIC_BOOTH_FIELDS),
      packageOverrides:
        holds === null && previous
          ? previous.packageOverrides
          : publicOverrides({ ...(local?.packageOverrides || {}), ...(holds || {}) }, PUBLIC_PACKAGE_FIELDS),
      settings: settings ? pick(settings, PUBLIC_SETTINGS_FIELDS) : previous?.settings ?? pick(local?.settings, PUBLIC_SETTINGS_FIELDS),
      currentPartners: partners ?? previous?.currentPartners ?? local?.currentPartners ?? [],
    },
  };
}

let last: any = null;
let retryAt = 0;

export async function getPublicSiteData() {
  // After a failed read, don't ask the database again for a few seconds
  if (last && Date.now() < retryAt) return last;
  const { failed, data } = await load(last);
  last = data;
  retryAt = failed ? Date.now() + RETRY_AFTER_FAILURE_MS : 0;
  return data;
}
