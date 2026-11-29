import { NextRequest, NextResponse } from "next/server";
import { tooManyRequests } from "@/lib/rateLimit";

// Fetches news thumbnails whose host blocks hotlinking (see components/news/NewsImage).
// Only raster images are ever served back, with headers that stop the browser from
// treating the response as a page, so this can't be used to host HTML/JS on our domain.

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = /^image\/(png|jpe?g|webp|gif|avif)$/i;

/** Blocks localhost, private, link-local and metadata addresses written as hostnames/IPs. */
function isPrivateHost(hostname: string) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local")) return true;
  if (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  // Bare numeric / hex hosts (e.g. 2130706433, 0x7f000001) are never real news hosts
  return /^(0x[0-9a-f]+|\d+)$/.test(h);
}

const SAFE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Content-Disposition": "inline",
};

export async function GET(req: NextRequest) {
  if (tooManyRequests(req, "proxy-image", 120, 60 * 1000)) {
    return new NextResponse("Too many requests", { status: 429 });
  }

  const imageUrl = new URL(req.url).searchParams.get("url");
  if (!imageUrl) return new NextResponse("Missing url parameter", { status: 400 });

  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    return new NextResponse("Invalid url", { status: 400 });
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password || isPrivateHost(parsed.hostname)) {
    return new NextResponse("URL not allowed", { status: 400 });
  }

  try {
    const response = await fetch(parsed.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/apng,image/*;q=0.8",
      },
    });

    if (!response.ok) {
      return new NextResponse("Image not available", { status: 502 });
    }

    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim();
    if (!ALLOWED_TYPES.test(contentType)) {
      return new NextResponse("Not an image", { status: 415 });
    }
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_BYTES) return new NextResponse("Image too large", { status: 413 });

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_BYTES) return new NextResponse("Image too large", { status: 413 });

    return new Response(arrayBuffer, {
      headers: {
        ...SAFE_HEADERS,
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return new NextResponse("Could not fetch image", { status: 502 });
  }
}
