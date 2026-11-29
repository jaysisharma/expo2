// Unguessable IDs for passes, bookings and dinner orders.
// 10 characters from a 31-letter alphabet (no 0/O, 1/I/L) ≈ 8 × 10^14 possibilities, so IDs
// can't be enumerated. Older 6-digit IDs (e.g. HHE27-236435) stay valid: every lookup is by exact ID.

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function randomCode(length = 10): string {
  const out: string[] = [];
  const buf = new Uint8Array(length * 2);
  while (out.length < length) {
    globalThis.crypto.getRandomValues(buf);
    for (const b of buf) {
      // 248 = 8 × 31: drop the top values so every letter is equally likely
      if (b < 248 && out.length < length) out.push(ALPHABET[b % 31]);
    }
  }
  return out.join("");
}

/** e.g. newId("HHE27") → "HHE27-K7QX9M2PDA" */
export function newId(prefix: string): string {
  return `${prefix}-${randomCode()}`;
}
