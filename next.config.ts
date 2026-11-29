import type { NextConfig } from "next";
import path from "path";
import { PDF_DOCS } from "./src/lib/pdfs";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname),
  experimental: {
    serverActions: {
      bodySizeLimit: "50mb",
    },
  },
  images: {
    // Only hosts the site really uses. "Any host" let anyone run their own images through our
    // Vercel image quota. Uploads go to Cloudinary; news thumbnails use /api/proxy-image instead.
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "www.ippan.org.np" },
      { protocol: "https", hostname: "ippan.org.np" },
      { protocol: "https", hostname: "encrypted-tbn0.gstatic.com" },
      { protocol: "https", hostname: "img.youtube.com" },
      { protocol: "https", hostname: "i.ytimg.com" },
    ],
  },
  // PDFs live only in public/files/. The list in src/lib/pdfs.ts drives both
  // the rewrites (old short URLs keep working) and the download headers.
  async rewrites() {
    return Object.values(PDF_DOCS).flatMap((doc) =>
      doc.aliases.map((alias) => ({ source: alias, destination: doc.url })),
    );
  },
  async headers() {
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(self)" },
      // Restricts framing and plugins without blocking the site's third-party scripts/images
      { key: "Content-Security-Policy", value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
    ];
    const pdfHeaders = Object.values(PDF_DOCS).flatMap((doc) =>
      [doc.url, ...doc.aliases].map((source) => ({
        source,
        headers: [
          { key: "Content-Disposition", value: `attachment; filename="${doc.filename}"` },
          { key: "Content-Type", value: "application/pdf" },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      })),
    );
    // The image proxy sets its own stricter CSP (sandbox), so it is left out of the site-wide one
    return [{ source: "/((?!api/proxy-image).*)", headers: securityHeaders }, ...pdfHeaders];
  },
};

export default nextConfig;
