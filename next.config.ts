import type { NextConfig } from "next";
import { FEATURED_DESIGNS } from "./src/data/featured-designs";

const nextConfig: NextConfig = {
  // `sharp` is a native module (image watermarking in the AI studio + jersey
  // maker). Keep it external, and force its platform binaries + libvips shared
  // lib into the functions that use it - the turbopack build otherwise
  // externalizes sharp but doesn't trace the `.so`, so it fails at runtime with
  // "Could not load the sharp module / libvips-cpp.so: cannot open".
  serverExternalPackages: ["sharp"],
  outputFileTracingIncludes: {
    "/api/design-request/\\[token\\]/ai-design": ["./node_modules/@img/**/*"],
    "/api/design-request/\\[token\\]/proof": ["./node_modules/@img/**/*"],
    "/api/design-lab/submit": ["./node_modules/@img/**/*"],
    "/api/design-lab/generate": ["./node_modules/@img/**/*"],
    "/api/order-issues": ["./node_modules/@img/**/*"],
  },
  // The individual-item shop is retired (zero orders; the business is team
  // orders). Old URLs 301 to the team hub; /product/* and /drops stay live.
  async redirects() {
    return [
      // Previous public search URLs. Point directly to the existing canonical pages.
      { source: "/custom-flag-football-uniforms-jerseys", destination: "/custom-flag-football-uniforms", permanent: true },
      { source: "/pickleball-shirts", destination: "/custom-pickleball-shirts", permanent: true },
      { source: "/slugger-athletics-custom-jersey-maker", destination: "/custom-jersey-maker", permanent: true },
      { source: "/slugger-vs-a-catalog-team-store-platform", destination: "/squadlocker-alternative", permanent: true },
      { source: "/about-us", destination: "/about", permanent: true },
      { source: "/order-tracking", destination: "/portal", permanent: true },
      { source: "/returns-exchanges", destination: "/returns", permanent: true },
      { source: "/custom-badminton-unif", destination: "/custom-badminton-uniforms", permanent: true },
      { source: "/custom-uniforms", destination: "/team-uniforms", permanent: true },
      { source: "/shop", destination: "/team-uniforms", permanent: true },
      { source: "/shop/:category", destination: "/team-uniforms", permanent: true },
      { source: "/drops", destination: "/team-uniforms", permanent: true },
      { source: "/design-lab", destination: "/custom-jersey-maker", permanent: true },
      { source: "/jersey-maker", destination: "/custom-jersey-maker", permanent: true },
    ];
  },
  // Baseline security headers (Lighthouse best-practices + clickjacking / MIME
  // hardening). Deliberately no Content-Security-Policy yet - a CSP would need
  // careful allow-listing of Stripe/Twilio/chat before it's safe to enforce.
  // SAMEORIGIN (not DENY) so our own pages can still be framed if ever needed;
  // Stripe checkout is a redirect flow, so this doesn't affect payments.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), interest-cohort=()" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      // Limit responsive homepage thumbnails to the curated public showcase.
      ...FEATURED_DESIGNS.map(({ image }) => new URL(image))
        .filter(url => url.origin === "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com" && url.pathname.startsWith("/featured/"))
        .map(({ hostname, pathname }) => ({ protocol: "https" as const, hostname, pathname, search: "" })),
      ...[
        "/design-studio/DR-NBK9QV-2026-09-04T21-54-59-992Z-mLHOV4l3ZhovUQVxIQDpWNPrCZ18Vv.png",
        "/team-orders/nick-etsey/2026-08-27T17-58-49-238Z-big-kick-energy-mockup-p6OU56TfGRIYEvHPrTi2mOEnMzl1NH.png",
      ].map((pathname) => ({ protocol: "https" as const, hostname: "wnbdipjkyfozqxrj.public.blob.vercel-storage.com", pathname, search: "" })),
      // Placeholder images for the design preview. Replace with real product CDN later.
      { protocol: "https", hostname: "placehold.co" },
      {
        protocol: "https",
        hostname: "wnbdipjkyfozqxrj.public.blob.vercel-storage.com",
        pathname: "/design-proofs/mamba-store-full-button-blood-qJytaaZ0JQ9VwzKHJZ9Tmd9fvVLZ4M.png",
        search: "",
      },
      {
        protocol: "https",
        hostname: "wnbdipjkyfozqxrj.public.blob.vercel-storage.com",
        pathname: "/design-studio/DR-0YPBP5-2026-08-11T15-10-58-265Z-9uJsQ7aq2OSF7SLxLzcXgfxy2BPeAv.png",
        search: "",
      },
    ],
  },
};

export default nextConfig;
