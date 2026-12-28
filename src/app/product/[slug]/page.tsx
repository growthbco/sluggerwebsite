import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import css from "@/components/shopping.module.css";
import { ProductGallery } from "@/components/product-gallery";
import { ProductPurchase } from "@/components/product-purchase";
import { getProduct, publicProducts, isPublicProduct, primaryImage, formatPrice } from "@/lib/catalog";

export function generateStaticParams() {
  return publicProducts.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const p = getProduct(slug);
  if (!p) return {};
  const description = p.description?.slice(0, 155) || `${p.name} - custom gear from Slugger Athletics.`;
  const url = `/product/${p.slug}`;
  const images = [{ url: primaryImage(p), alt: p.images[0]?.alt || p.name }];
  return {
    title: p.name,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Slugger Athletics", title: p.name, description, url, images },
    twitter: { card: "summary_large_image", title: p.name, description, images },
    robots: isPublicProduct(p) ? undefined : { index: false, follow: false },
  };
}

// Uniforms (and hoodies) get name/number personalization.
function customFieldsFor(category: string) {
  if (category === "uniforms" || category === "accessories") {
    return [
      { label: "Player Name", maxLength: 20 },
      { label: "Number", maxLength: 4 },
    ];
  }
  if (category === "chains") {
    return [
      { label: "Chain colors", maxLength: 60 },
      { label: "Pendant / logo idea", maxLength: 120 },
      { label: "Team or wording", maxLength: 40 },
    ];
  }
  return [];
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const p = getProduct(slug);
  if (!p) notFound();

  const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";
  const url = new URL(`/product/${p.slug}`, SITE).href;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.description,
    url,
    image: p.images.map((i) => new URL(i.src, SITE).href),
    brand: { "@type": "Brand", name: "Slugger Athletics" },
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "USD",
      price: (p.priceCents / 100).toFixed(2),
      availability: p.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
  };

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: new URL("/", SITE).href },
      { "@type": "ListItem", position: 2, name: "Team Uniforms", item: new URL("/team-uniforms", SITE).href },
      { "@type": "ListItem", position: 3, name: p.name, item: url },
    ],
  };

  return (
    <div className={css.shop}>
      <div className={`${css.wrap} ${css.product}`}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }} />

        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="text-sm text-muted mb-6">
          <Link href="/" className="hover:text-brand">Home</Link>
          <span className="mx-2">/</span>
          <Link href="/team-uniforms" className="hover:text-foreground">Gear</Link>
          <span className="mx-2">/</span>
          <span className="capitalize">{p.category}</span>
          <span className="mx-2">/</span>
          <span className="text-foreground/80">{p.name}</span>
        </nav>

        <div className={css.catalog}>
          <ProductGallery images={p.images} name={p.name} />

          <div>
            <span className={css.kicker}>{p.categoriesRaw[0] ?? p.category}</span>
            <h1 className={css.title}>{p.name}</h1>
            <p className="text-brand text-2xl sm:text-3xl font-semibold">{formatPrice(p.priceCents)}</p>

            {p.description && p.description.length <= 400 && (
              <p className="mt-5 text-muted leading-relaxed whitespace-pre-line">{p.description}</p>
            )}

            <div className="mt-4 flex items-center gap-2 text-sm text-muted">
              <span className="text-brand">✓</span> Free custom design · 3-week standard production
            </div>

            <div className="mt-5 pt-5 border-t border-line">
              <ProductPurchase
                slug={p.slug}
                name={p.name}
                image={primaryImage(p)}
                priceCents={p.priceCents}
                sizes={p.sizes}
                inStock={p.inStock}
                customFields={customFieldsFor(p.category)}
              />
            </div>
            {p.description && p.description.length > 400 && (
              <details className="mt-6 border-y border-line">
                <summary className="py-4 font-semibold hover:text-brand">Product details</summary>
                <p className="pb-5 text-muted leading-relaxed whitespace-pre-line">{p.description}</p>
              </details>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
