// Server-only, read-saving view of the registrations collection. It never writes to the database.
//
// The whole collection is read once per server instance, then only records that were added
// or changed since the last look. It is read in full again when a registration is deleted,
// and every few hours to pick up edits made by hand in the Firebase console.
import "server-only";
import { unstable_cache } from "next/cache";
import { TAGS } from "./cacheTags";
import { db, collection, doc, getDoc, getDocs, limit, query, where } from "./firestoreServer";
import { COLLECTIONS } from "./firebaseDb";

const DELTA_EVERY_MS = 20_000;
const FULL_EVERY_MS = 3 * 60 * 60_000;
// Re-read a little further back than the last look, to allow for clock differences between instances
const OVERLAP_MS = 2 * 60_000;

let byId = new Map<string, any>();
let sorted: any[] | null = null;
let fullAt = 0;
let checkedAt = 0;
let inFlight: Promise<void> | null = null;
let seenRemoval = "";

// Changes only when a registration is deleted on any server. Costs no database reads.
const removalMarker = unstable_cache(async () => `${Date.now()}-${Math.random()}`, ["expo-removal-marker"], {
  tags: [TAGS.registrationRemoved],
});

const registrations = () => collection(db, COLLECTIONS.REGISTRATIONS);
const toRecord = (d: { id: string; data: () => any }) => ({ ...d.data(), id: d.id });

async function refresh(force: boolean) {
  const now = Date.now();
  const removal = await removalMarker().catch(() => seenRemoval);
  if (!fullAt || removal !== seenRemoval || now - fullAt > FULL_EVERY_MS) {
    const snap = await getDocs(registrations());
    byId = new Map(snap.docs.map((d) => [d.id, toRecord(d)]));
    fullAt = checkedAt = now;
    seenRemoval = removal;
    sorted = null;
    return;
  }
  if (!force && now - checkedAt < DELTA_EVERY_MS) return;

  const since = new Date(checkedAt - OVERLAP_MS).toISOString();
  const snaps = await Promise.all(
    ["registeredAt", "updatedAt"].map((field) => getDocs(query(registrations(), where(field, ">", since))))
  );
  for (const snap of snaps) {
    for (const d of snap.docs) byId.set(d.id, toRecord(d));
    if (snap.docs.length) sorted = null;
  }
  checkedAt = now;
}

/**
 * Every registration, newest first. Returns null only if the database can't be read
 * and nothing has been loaded yet. `force` looks for changes right now.
 */
export async function getAllRegistrations({ force = false } = {}): Promise<any[] | null> {
  try {
    if (force && inFlight) await inFlight.catch(() => {});
    inFlight ??= refresh(force).finally(() => {
      inFlight = null;
    });
    await inFlight;
  } catch (error) {
    console.warn("[registrationCache] Could not read registrations:", error);
    if (!fullAt) return null;
  }
  sorted ??= [...byId.values()].sort((a, b) =>
    String(b.registeredAt || "").localeCompare(String(a.registeredAt || ""))
  );
  // A copy of the list, so callers can reorder or filter it freely
  return sorted.slice();
}

/** Apply a change made by this instance, so it shows immediately. */
export function rememberRegistration(record: any) {
  if (!fullAt || !record?.id) return;
  byId.set(record.id, { ...byId.get(record.id), ...record });
  sorted = null;
}

export function forgetRegistration(id: string) {
  if (byId.delete(id)) sorted = null;
}

/**
 * Finds one pass holder by pass ID, email, phone or transaction ID, searching the whole
 * collection with targeted queries (a few reads, however many registrations there are).
 * Returns null when there is no such person, and THROWS when the database can't be read,
 * so a gate is never told "not found" because of an outage.
 */
export async function findRegistrationByKey(input: string): Promise<any | null> {
  const key = input.trim();
  if (!key) return null;

  if (!key.includes("/")) {
    for (const id of new Set([key, key.toUpperCase()])) {
      const snap = await getDoc(doc(db, COLLECTIONS.REGISTRATIONS, id));
      if (snap.exists()) return { ...snap.data(), id: snap.id };
    }
  }

  const attempts: [string, string][] = [
    ["email", key.toLowerCase()],
    ["email", key],
    ["phone", key],
    ["transactionId", key],
    ["transactionId", key.toUpperCase()],
  ];
  const tried = new Set<string>();
  for (const [field, value] of attempts) {
    if (tried.has(`${field}:${value}`)) continue;
    tried.add(`${field}:${value}`);
    const snap = await getDocs(query(registrations(), where(field, "==", value), limit(10)));
    if (snap.docs.length) {
      return snap.docs
        .map(toRecord)
        .sort((a, b) => String(b.registeredAt || "").localeCompare(String(a.registeredAt || "")))[0];
    }
  }
  return null;
}
