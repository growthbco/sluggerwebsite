import { ShopIntro } from "@/components/shop-intro";
import type { Metadata } from "next";
import Link from "next/link";
import { SERVICE_GROUPS, type Service } from "@/lib/services-list";
import { PUBLIC_TIMELINE_COPY } from "@/lib/customer-policy";

export const metadata: Metadata = {
  title: "Services & Pricing - Custom Hats, Uniforms & Embroidery",
  description:
    "Every service we offer with upfront pricing - custom embroidered hats from $30, sublimated team uniforms, free mockups, and easy team ordering tools.",
  openGraph: {
    title: "Services & Pricing - Custom Hats, Uniforms & Embroidery",
    description:
      "Every service we offer with upfront pricing - embroidered hats from $30, sublimated uniforms, free mockups, and easy team ordering tools.",
    type: "website",
    url: "/services",
  },
  alternates: { canonical: "/services" },
};

const SITE = "https://sluggerathletics.com";

// Turn a display price ("$25", "From $25", "Free") into a schema.org price.
function schemaPrice(price: string | null): string | null {
  if (!price) return null;
  if (price === "Free") return "0";
  const m = price.match(/\$(\d+(?:\.\d+)?)/);
  return m ? m[1] : null;
}

function offerJsonLd(s: Service) {
  const price = schemaPrice(s.price);
  return {
    "@type": "Offer",
    itemOffered: {
      "@type": "Service",
      name: s.name,
      description: s.description,
      url: `${SITE}${s.href}`,
      provider: { "@type": "LocalBusiness", name: "Slugger Athletics" },
    },
    ...(price !== null ? { price, priceCurrency: "USD" } : {}),
  };
}

export default function ServicesPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "OfferCatalog",
    name: "Slugger Athletics Services",
    url: `${SITE}/services`,
    itemListElement: SERVICE_GROUPS.map((g) => ({
      "@type": "OfferCatalog",
      name: g.title,
      itemListElement: g.services.map(offerJsonLd),
    })),
  };

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Hero */}
      <ShopIntro photo={{ src: "/media/450164625_1328087788578011_6133848037475787248_n.jpg", alt: "Three embroidered team caps with matching lettering and a custom player number", position: "50% 51%" }}>
        <span className="shop-label">In-House Design &amp; Embroidery · Free Mockups · Upfront Pricing</span>
        <h1>Our <em>Services</em></h1>
        <p className="mt-5 text-lg text-muted max-w-2xl mx-auto">
          Everything we make and how much it costs - custom embroidered hats, fully sublimated
          team uniforms, and the free design and team order tools that come with every job. Product
          prices are shown up front; tax, shipping, and any disclosed specialty setup fee are separate.
        </p>
        <p className="mt-3 text-sm text-muted max-w-2xl mx-auto">{PUBLIC_TIMELINE_COPY}</p>
        <div className="mt-8 flex flex-wrap gap-4 justify-center">
          <Link href="/team-order" className="clip-slant bg-brand text-on-brand display text-lg px-8 py-4 hover:bg-brand-dark transition-colors">
            Start an Order
          </Link>
          <Link href="/contact" className="clip-slant border border-line text-foreground display text-lg px-8 py-4 hover:bg-foreground/5 transition-colors">
            Get a Quote
          </Link>
        </div>
      </ShopIntro>

      {/* Service groups */}
      {SERVICE_GROUPS.map((group, i) => (
        <section key={group.title} className={i % 2 === 0 ? "shop-paper border-y border-line" : undefined}>
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
            <h2 className="display text-3xl sm:text-4xl text-foreground">{group.title}</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {group.services.map((s) => (
                <div key={s.name} className="bg-ink border border-line p-6 flex flex-col">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="display text-lg text-foreground">{s.name}</h3>
                    {s.price && (
                      <span className="display text-brand whitespace-nowrap">{s.price}</span>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-muted flex-1">{s.description}</p>
                  <Link href={s.href} aria-label={`Learn more about ${s.name}`} className="mt-4 inline-block text-sm text-brand underline underline-offset-4">
                    Learn more
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>
      ))}

      {/* CTA */}
      <section className="mx-auto max-w-4xl px-4 sm:px-6 py-16 text-center">
        <h2 className="display text-3xl sm:text-4xl text-foreground">Ready When You Are</h2>
        <p className="mt-4 text-muted max-w-2xl mx-auto">
          Not sure where to start? Send us your logo or idea and we&apos;ll design it free, show
          you a proof, and quote the whole job. See the{" "}
          <Link href="/pricing" className="text-brand hover:underline">full price list</Link> for
          every item we make.
        </p>
        <p className="mt-6 text-muted">
          Call <a href="tel:+13524147270" className="text-brand hover:underline">352-414-7270</a> or
          email <a href="mailto:apparel@sluggerathletics.com" className="text-brand hover:underline">apparel@sluggerathletics.com</a>
        </p>
        <Link href="/team-order" className="inline-block mt-8 clip-slant bg-brand text-on-brand display text-lg px-8 py-4 hover:bg-brand-dark transition-colors">
          Start Your Order
        </Link>
      </section>
    </div>
  );
}
