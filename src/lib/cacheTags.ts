// Server-only. Names for the stored copies of database data, and how to mark them out of date.
import "server-only";
import { revalidateTag } from "next/cache";

export const TAGS = {
  content: "expo-content", // stalls, sponsorship holds, settings, news, partners
  office: "expo-office", // inquiries and stall bookings (admin only)
  registrationRemoved: "expo-registration-removed",
};

/** Call after a successful write, so every server reads that data again on its next request. */
export function changed(tag: string) {
  try {
    revalidateTag(tag);
  } catch {
    // Outside a request (scripts): the stored copy expires on its own
  }
}
