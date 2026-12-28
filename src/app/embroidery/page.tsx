import { ShopIntro } from "@/components/shop-intro";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { byCategory, primaryImage } from "@/lib/catalog";

export const metadata: Metadata = {
  title: "Custom Embroidery in Ocala, FL - Embroidered Team Hats & Apparel",
  description:
    "Custom embroidery in Ocala, FL. Slugger Athletics embroiders team hats, caps, polos, jackets, and bags with your logo. Free design, fast turnaround, local service across Central Florida.",
  keywords: [
    "embroidery Ocala",
    "custom embroidery Ocala FL",
    "embroidered hats Ocala",
    "team hats embroidery",
    "custom embroidered caps Florida",
    "logo embroidery Central Florida",
  ],
  alternates: { canonical: "/embroidery" },
};

const WHAT_WE_EMBROIDER = [
  { t: "Team Hats & Caps", d: "Fitted, snapback, and trucker caps with 3D puff or flat embroidery of your team logo or wordmark." },
  { t: "Polos & Coaches' Gear", d: "Sideline-ready polos, quarter-zips, and jackets embroidered with names, numbers, and logos." },
  { t: "Bags & Accessories", d: "Duffle bags, backpacks, and beanies embroidered to round out your team's look." },
  { t: "Business & Spirit Wear", d: "Local business uniforms, booster club gear, and school spirit wear - embroidered to look professional." },
];

const PROCESS = [
  { n: 1, t: "Send your logo", d: "Share your logo or idea - our in-house team digitizes it into a stitch-ready file (one-time fee, skipped if you bring your own embroidery file)." },
  { n: 2, t: "Approve a proof", d: "We send a free proof so you can see exactly how the stitch-out will look before we run it." },
  { n: 3, t: "We stitch & ship", d: "Embroidery is done in-house, so turnaround is quick - small orders in days, larger runs in a week or two." },
];

const EMBROIDERY_FAQS = [
  { q: "How much does custom embroidery cost in Ocala?", a: "Custom embroidered hats start at $30 each. We quote polos, jackets and bags individually. There's a one-time digitizing fee to convert your logo into a stitch file (waived if you bring your own embroidery file), and no per-color charges." },
  { q: "Is there a minimum for embroidered items?", a: "We ask for a 6-piece minimum per design on hats and apparel so the one-time setup is worth it. Smaller runs are sometimes possible - just ask." },
  { q: "How long does custom embroidery take?", a: "Because we stitch in-house in Ocala, small orders are often ready in a few days and larger runs in a week or two after you approve the proof." },
  { q: "Do you offer 3D puff embroidery?", a: "Yes - flat or raised 3D puff embroidery on caps, your choice. We'll show you both on the proof if you're not sure." },
  { q: "Can you embroider hats and apparel I supply?", a: "We usually embroider our own quality blanks (Flexfit, Pacific Headwear, and similar) so the stitch-out looks its best and holds up, but reach out about supplied goods and we'll let you know." },
];

export default function EmbroideryPage() {
  const manualHats = [
    { src: "/products/hats/pine-ridge-flexfit.jpg", alt: "Pine Ridge Outdoors custom embroidered Flexfit hat - Slugger Athletics Ocala FL" },
    { src: "/products/hats/mamba-m-flexfit.jpg", alt: "Black Flexfit hat with white 3D puff M embroidery - Slugger Athletics Ocala FL" },
    { src: "/products/hats/palma-cleaning-flexfit.jpg", alt: "Palma Cleaning custom embroidered black Flexfit hat - Slugger Athletics Ocala FL" },
  ];
  const hatExamples = byCategory("hats").slice(0, 4 - manualHats.length);

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      serviceType: "Custom Embroidery",
      provider: { "@id": "https://sluggerathletics.com/#business" },
      areaServed: "Ocala, FL and Central Florida",
      description:
        "Custom embroidery for team hats, caps, polos, jackets, and bags in Ocala, FL.",
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: EMBROIDERY_FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ];

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Hero */}
      <ShopIntro photo={{ src: "/products/hats/pine-ridge-flexfit.jpg", alt: "Pine Ridge embroidered cap", position: "center" }}>
        <span className="shop-label">Custom Embroidery · Ocala, FL</span>
        <h1>Custom Embroidery <em>in Ocala</em></h1>
        <p className="mt-5 text-lg text-muted max-w-2xl mx-auto">
          Slugger Athletics is your local source for{" "}
          <Link href="/custom-hats" className="text-foreground font-semibold underline underline-offset-4 decoration-brand hover:text-brand transition-colors">
            custom embroidered team hats
          </Link>
          , caps, polos, and apparel in Ocala and across Central Florida. We embroider
          your logo with crisp, durable stitching - designed in-house, free of charge,
          and shipped fast.
        </p>
        <div className="mt-8 flex flex-wrap gap-4 justify-center">
          <Link href="/team-order" className="clip-slant bg-brand text-on-brand display text-lg px-8 py-4 hover:bg-brand-dark transition-colors">
            Start an Order
          </Link>
          <Link href="/contact" className="clip-slant border border-line text-foreground display text-lg px-8 py-4 hover:bg-foreground/5 transition-colors">
            Get a Quote
          </Link>
        </div>
      </ShopIntro>

      {/* What we embroider */}
      <section className="shop-paper border-y border-line">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
          <h2 className="display text-3xl sm:text-4xl text-foreground">What We Embroider</h2>
          <p className="mt-3 text-muted max-w-2xl">
            From a single embroidered cap to a full team set, we handle it all in-house.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {WHAT_WE_EMBROIDER.map((w) => (
              <div key={w.t} className="bg-ink border border-line p-6">
                <h3 className="display text-lg text-foreground">{w.t}</h3>
                <p className="mt-2 text-sm text-muted">{w.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Examples */}
      {(hatExamples.length > 0 || manualHats.length > 0) && (
        <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
          <h2 className="display text-3xl sm:text-4xl text-foreground">Recent Embroidered Hats</h2>
          <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
            {manualHats.map((m) => (
              <div key={m.src} className="bg-white p-3 border border-line">
                <div className="relative aspect-square">
                  <Image src={m.src} alt={m.alt} fill sizes="25vw" className="object-contain p-2" unoptimized />
                </div>
              </div>
            ))}
            {hatExamples.map((p) => (
              <div key={p.slug} className="bg-white p-3 border border-line">
                <div className="relative aspect-square">
                  <Image src={primaryImage(p)} alt={`${p.name} - custom embroidery Ocala`} fill sizes="25vw" className="object-contain p-2" unoptimized />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Process */}
      <section className="bg-steel border-y border-line">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-16">
          <h2 className="display text-3xl sm:text-4xl text-foreground text-center">How It Works</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {PROCESS.map((s) => (
              <div key={s.n} className="text-center">
                <div className="mx-auto h-12 w-12 grid place-items-center clip-slant bg-brand text-on-brand display text-xl">{s.n}</div>
                <h3 className="display text-lg text-foreground mt-4">{s.t}</h3>
                <p className="mt-2 text-sm text-muted">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-4xl px-4 sm:px-6 py-16">
        <h2 className="display text-3xl sm:text-4xl text-foreground">Custom Embroidery FAQ</h2>
        <div className="mt-6 divide-y divide-[color:var(--line)] border-y border-line">
          {EMBROIDERY_FAQS.map((f) => (
            <details key={f.q} className="group py-4">
              <summary className="cursor-pointer list-none flex items-center justify-between gap-3 text-foreground display">
                {f.q}
                <span className="text-muted transition-transform group-open:rotate-45">＋</span>
              </summary>
              <p className="mt-2 text-sm text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Local SEO + CTA */}
      <section className="mx-auto max-w-4xl px-4 sm:px-6 py-16 text-center">
        <h2 className="display text-3xl sm:text-4xl text-foreground">Embroidery Near You in Central Florida</h2>
        <p className="mt-4 text-muted max-w-2xl mx-auto">
          Based in Ocala, we serve teams, leagues, schools, and businesses throughout
          Marion County and Central Florida - including The Villages, Gainesville, and
          surrounding areas. Looking for <strong className="text-foreground">embroidery in Ocala</strong>?
          We make custom embroidered hats and apparel easy - and if you&apos;re outside Florida,
          we ship <Link href="/custom-hats" className="text-brand hover:underline">custom embroidered hats</Link> nationwide.
        </p>
        <p className="mt-6 text-muted">
          Call <a href="tel:+13524147270" className="text-brand hover:underline">352-414-7270</a> or
          email <a href="mailto:apparel@sluggerathletics.com" className="text-brand hover:underline">apparel@sluggerathletics.com</a>
        </p>
        <Link href="/team-order" className="inline-block mt-8 clip-slant bg-brand text-on-brand display text-lg px-8 py-4 hover:bg-brand-dark transition-colors">
          Start Your Embroidery Order
        </Link>
      </section>
    </div>
  );
}
