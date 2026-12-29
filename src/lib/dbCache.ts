// Server-only. One stored copy of rarely-changing data, shared by all servers, so that traffic
// and open admin screens don't turn into database reads. Saving through lib/firebaseDb marks it
// out of date straight away; the time limit only covers edits made by hand in the Firebase console.
import "server-only";
import { unstable_cache } from "next/cache";
import { TAGS } from "@/lib/cacheTags";
import {
  getFirebaseBoothOverrides,
  getFirebaseCurrentPartners,
  getFirebaseInquiries,
  getFirebaseNews,
  getFirebaseSettings,
  getFirebaseSponsorshipHolds,
  getFirebaseStallBookings,
} from "@/lib/firebaseDb";

const MAX_AGE_SECONDS = 30 * 60;

// A result with a failed read is handed to the caller but never stored
class Incomplete<T> extends Error {
  constructor(public data: T) {
    super("Some data could not be read");
  }
}

function stored<T extends Record<string, unknown>>(load: () => Promise<T>, key: string, tag: string) {
  const cached = unstable_cache(
    async () => {
      const data = await load();
      if (Object.values(data).some((v) => v === null)) throw new Incomplete(data);
      return data;
    },
    [key],
    { tags: [tag], revalidate: MAX_AGE_SECONDS }
  );
  /** `live` skips the stored copy: used before changing something. */
  return async ({ live = false } = {}): Promise<T> => {
    if (live) return load();
    try {
      return await cached();
    } catch (error) {
      if (error instanceof Incomplete) return error.data as T;
      throw error;
    }
  };
}

export const readContent = stored(
  async () => {
    const [booths, holds, settings, news, partners] = await Promise.all([
      getFirebaseBoothOverrides(),
      getFirebaseSponsorshipHolds(),
      getFirebaseSettings(),
      getFirebaseNews(),
      getFirebaseCurrentPartners(),
    ]);
    return { booths, holds, settings, news, partners };
  },
  "expo-content-v1",
  TAGS.content
);

export const readOffice = stored(
  async () => {
    const [inquiries, stallBookings] = await Promise.all([getFirebaseInquiries(), getFirebaseStallBookings()]);
    return { inquiries, stallBookings };
  },
  "expo-office-v1",
  TAGS.office
);
