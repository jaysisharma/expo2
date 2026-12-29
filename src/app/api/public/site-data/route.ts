import { NextResponse } from "next/server";
import { getPublicSiteData } from "@/lib/siteData";

export const dynamic = "force-dynamic";

// The same answer for every visitor (no cookies are read), so the CDN may share it.
export async function GET() {
  try {
    return NextResponse.json(
      { success: true, data: await getPublicSiteData() },
      { headers: { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=30" } }
    );
  } catch (error) {
    console.warn("[site-data] failed:", error);
    return NextResponse.json({ success: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
