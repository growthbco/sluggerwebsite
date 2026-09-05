import type { MetadataRoute } from "next";
import { publicProducts } from "@/lib/catalog";
import { SPORT_PAGES } from "@/lib/sport-pages";
import { SERVICE_AREAS } from "@/lib/service-areas";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";

export default function sitemap(): MetadataRoute.Sitemap {
  const staticPaths = [
    "", "/team-uniforms", "/embroidery", "/custom-hats", "/custom-beanies", "/hype-chains", "/gallery",
    "/team-order", "/services", "/pricing", "/portal", "/size-guide", "/faq", "/contact", "/about", "/shipping", "/returns",
    "/privacy", "/terms",
    "/custom-sublimated-jerseys", "/custom-practice-jerseys", "/design", "/custom-jersey-maker", "/team-stores",
    "/squadlocker-alternative", "/halloween-jerseys", "/christmas-jerseys",
    "/custom-kickball-jerseys", "/league-uniform-packages", "/jersey-samples",
    ...SPORT_PAGES.map((p) => `/${p.slug}`),
    ...SERVICE_AREAS.map((a) => `/custom-uniforms/${a.slug}`),
  ];

  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = staticPaths.map((p) => ({
    url: `${SITE}${p}`,
    lastModified: now,
    changeFrequency: p === "" ? "weekly" : "monthly",
    priority: p === "" ? 1 : 0.7,
  }));

  const productEntries: MetadataRoute.Sitemap = publicProducts.map((p) => ({
    url: `${SITE}/product/${p.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  return [...staticEntries, ...productEntries];
}
