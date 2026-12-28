import { ShopIntro } from "@/components/shop-intro";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { byCategory, primaryImage } from "@/lib/catalog";
import { ExpandableImage } from "@/components/expandable-image";

export const metadata: Metadata = {
  // Keep the pre-template title under ~45 chars: the layout appends
  // "| Slugger Athletics" and Google truncates around 60.
  title: "Custom Embroidered Hats - In-House in Ocala",
  description:
    "Custom embroidered hats from $30 - Flexfit caps, snapbacks, and truckers stitched in-house in Ocala for quick turnaround. 6-hat minimum per design.",
  openGraph: {
    title: "Custom Embroidered Hats - In-House in Ocala",
    description:
      "Fitted Flexfit caps, snapbacks, and trucker hats embroidered with your logo - from $30, stitched in-house for fast turnaround.",
    type: "website",
    url: "/custom-hats",
  },
  twitter: {
    card: "summary_large_image",
    title: "Custom Embroidered Hats - In-House in Ocala",
    description:
      "Fitted Flexfit caps, snapbacks, and trucker hats embroidered with your logo - from $30, stitched in-house for fast turnaround.",
  },
  keywords: [
    "custom embroidered hats",
    "custom embroidered hats Ocala",
    "custom team hats",
    "custom fitted hats",
    "custom snapback hats",
    "custom embroidered trucker hats",
    "embroidered baseball hats",
    "personalized embroidered hats",
  ],
  alternates: { canonical: "/custom-hats" },
};

// Styles come straight from the real price list (src/lib/pricing.ts): fitted
// Flexfit $30 XS-XXL, snapback/trucker $30 OSFM, performance $38, +$5 embroidered back number.
const STYLES = [
  {
    t: "Custom Fitted Hats",
    price: "$30",
    d: "Cap America and Pacific Headwear performance caps with Flexfit stretch. True fitted feel in sizes XS through XXL, embroidered with your logo front and center.",
  },
  {
    t: "Performance Caps",
    price: "$38",
    d: "Our premium cap: a moisture-wicking, water-resistant performance shell that sheds rain and pulls sweat away. Built for game day in any weather. One size fits most, in limited colors - black, white, and gray.",
  },
  {
    t: "Custom Snapback Hats",
    price: "$30",
    d: "Premium trucker-style snapbacks with a structured front panel and breathable mesh back. One size fits most - perfect for teams, fans, and businesses.",
  },
  {
    t: "Custom Trucker Hats",
    price: "$30",
    d: "Classic mesh-back truckers embroidered with your design. Great for leagues, tournaments, and giveaways where everyone wants one look.",
  },
  {
    t: "Embroidered Numbers",
    price: "+$5",
    d: "Add a player number embroidered on the back of any hat. Team orders capture each player's number automatically.",
  },
];

const FAQS = [
  {
    q: "Is there a minimum order for custom embroidered hats?",
    a: "Custom embroidered hats start at 6 hats per design - same as the rest of our custom gear, since every design takes real digitizing and setup. The price stays flat per hat whether you order 6 or 60.",
  },
  {
    q: "How much do custom embroidered hats cost?",
    a: "Fitted Flexfit caps, snapbacks, and trucker hats are $30, and our water-resistant performance caps are $38. An embroidered number on the back adds $5. Mockups are free; a one-time digitizing fee applies if we create the embroidery file from your logo - bring your own stitch file and there is no fee.",
  },
  {
    q: "Do you charge a digitizing or setup fee?",
    a: "The mockup is free. If we create the stitch-ready embroidery file from your logo, there is a one-time digitizing fee per design. Already have an embroidery file (DST or EMB)? Bring it and there is no fee at all.",
  },
  {
    q: "Can you do 3D puff embroidery?",
    a: "Yes - we do both 3D puff embroidery for bold, raised lettering and flat embroidery for detailed logos. We'll recommend the right style for your artwork on your proof.",
  },
  {
    q: "How long do custom hats take?",
    a: "Hats are embroidered right here in our Ocala shop. When we have your hat style and colors in stock, orders are usually ready in a couple of days; if we need to order the blank hats in, plan on about a week or so. Rush options are available if you're on a deadline.",
  },
  {
    q: "What logo file do I need?",
    a: "Anything works - a PNG, JPG, PDF, or even a photo of your old gear. We redraw and digitize it into a stitch-ready file (one-time digitizing fee), and you approve the result before production. If you already have a DST or EMB embroidery file, send that and skip the fee.",
  },
];

export default function CustomHatsPage() {
  // Curated embroidered-hat photos (real work), shown before catalog items.
  const manualHats = [
    { src: "/products/hats/pine-ridge-flexfit.jpg", alt: "Pine Ridge Outdoors custom embroidered Flexfit hat - Slugger Athletics Ocala FL" },
    { src: "/products/hats/mamba-m-flexfit.jpg", alt: "Black Flexfit hat with white 3D puff M embroidery - Slugger Athletics Ocala FL" },
    { src: "/products/hats/palma-cleaning-flexfit.jpg", alt: "Palma Cleaning custom embroidered black Flexfit hat - Slugger Athletics Ocala FL" },
  ];
  const hatExamples = byCategory("hats").slice(0, 4 - manualHats.length);

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Custom Embroidered Hats",
      description:
        "Custom embroidered fitted, snapback, and trucker hats stitched in-house in Ocala, Florida. 6-hat minimum per design.",
      brand: { "@type": "Brand", name: "Slugger Athletics" },
      offers: {
        "@type": "AggregateOffer",
        lowPrice: "30.00",
        highPrice: "38.00",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        seller: { "@type": "LocalBusiness", name: "Slugger Athletics" },
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQS.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Hero */}
      <ShopIntro photo={{ src: "/products/hats/mamba-m-flexfit.jpg", alt: "Mamba Flexfit cap with custom embroidery", position: "center" }}>
        <span className="shop-label">Stitched In-House · Free Mockups · From $30</span>
        <h1>Custom Embroidered <em>Hats</em></h1>
        <p className="mt-5 text-lg text-muted max-w-2xl mx-auto">
          Fitted Flexfit caps, snapbacks, and trucker hats embroidered with your logo - flat
          pricing at <strong className="text-foreground">$30-38 per hat</strong> with a{" "}
          <strong className="text-foreground">6-hat minimum per design</strong>. Your mockup is
          free. If we create the stitch-ready embroidery file from your logo there is a one-time
          digitizing fee - or bring your own embroidery file and skip it. Every hat is embroidered
          right here in our Ocala shop - in-stock styles are usually ready in a couple of days
          (about a week if we need to order your blanks in).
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

      {/* Styles + pricing */}
      <section className="shop-paper border-y border-line">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
          <h2 className="display text-3xl sm:text-4xl text-foreground">Hat Styles & Pricing</h2>
          <p className="mt-3 text-muted max-w-2xl">
            Every hat is embroidered in-house on Cap America and Pacific Headwear blanks -
            the same caps the big brands use. See the{" "}
            <Link href="/pricing" className="text-brand hover:underline">full price list</Link> for
            everything we make.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STYLES.map((s) => (
              <div key={s.t} className="bg-ink border border-line p-6">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="display text-lg text-foreground">{s.t}</h3>
                  <span className="display text-brand">{s.price}</span>
                </div>
                <p className="mt-2 text-sm text-muted">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Examples */}
      {(hatExamples.length > 0 || manualHats.length > 0) && (
        <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
          <h2 className="display text-3xl sm:text-4xl text-foreground">Recent Custom Hats</h2>
          <p className="mt-3 text-muted max-w-2xl">
            A few embroidered hats fresh off the machine - see more real work in{" "}
            <Link href="/gallery" className="text-brand hover:underline">the gallery</Link>.
          </p>
          <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
            {manualHats.map((m) => (
              <div key={m.src} className="bg-white p-3 border border-line">
                <div className="relative aspect-square">
                  <ExpandableImage src={m.src} alt={m.alt} imgClassName="object-contain p-2" sizes="25vw" unoptimized />
                </div>
              </div>
            ))}
            {hatExamples.map((p) => (
              <Link key={p.slug} href={`/product/${p.slug}`} className="bg-white p-3 border border-line group">
                <div className="relative aspect-square">
                  <Image src={primaryImage(p)} alt={`${p.name} - custom embroidered hat`} fill sizes="25vw" className="object-contain p-2 transition-transform group-hover:scale-105" unoptimized />
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 3D puff vs flat */}
      <section className="bg-steel border-y border-line">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-16">
          <h2 className="display text-3xl sm:text-4xl text-foreground text-center">3D Puff or Flat Embroidery</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <div className="bg-ink border border-line p-6">
              <h3 className="display text-lg text-foreground">3D Puff Embroidery</h3>
              <p className="mt-2 text-sm text-muted">
                Bold, raised stitching that pops off the cap - the look you see on pro ball caps.
                Best for big letters, numbers, and simple logos that should read from the bleachers.
              </p>
            </div>
            <div className="bg-ink border border-line p-6">
              <h3 className="display text-lg text-foreground">Flat Embroidery</h3>
              <p className="mt-2 text-sm text-muted">
                Crisp, detailed stitching for full-color logos, mascots, and fine text. Durable,
                washable, and sharp - ideal for business logos and detailed team crests.
              </p>
            </div>
          </div>
          <p className="mt-8 text-center text-muted">
            Not sure which fits your logo? Send it over - we&apos;ll show you a proof in both
            directions if it&apos;s a close call.
          </p>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-5xl px-4 sm:px-6 py-16">
        <h2 className="display text-3xl sm:text-4xl text-foreground text-center">How It Works</h2>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {[
            { n: 1, t: "Send your logo", d: "Share your logo or idea - our in-house team digitizes it into a stitch-ready file (one-time fee, skipped if you bring your own embroidery file)." },
            { n: 2, t: "Approve a proof", d: "We send a free proof so you see exactly how the stitch-out will look before we run it." },
            { n: 3, t: "We stitch & ship", d: "Hats are stitched in-house, so most orders are ready fast - days for small runs, about a week or two for big ones." },
          ].map((s) => (
            <div key={s.n} className="text-center">
              <div className="mx-auto h-12 w-12 grid place-items-center clip-slant bg-brand text-on-brand display text-xl">{s.n}</div>
              <h3 className="display text-lg text-foreground mt-4">{s.t}</h3>
              <p className="mt-2 text-sm text-muted">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Who it's for + internal links */}
      <section className="bg-steel border-y border-line">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-16 text-center">
          <h2 className="display text-3xl sm:text-4xl text-foreground">Hats for Teams, Businesses & Fans</h2>
          <p className="mt-4 text-muted max-w-2xl mx-auto">
            We embroider baseball and softball team hats with matching player numbers, business
            caps with your company logo, and one-off personalized hats for fans and gifts. For
            colder days, check out our{" "}
            <Link href="/custom-beanies" className="text-brand hover:underline">custom beanies</Link>{" "}
            too. Hats pair perfectly with our{" "}
            <Link href="/team-uniforms" className="text-brand hover:underline">custom team uniforms</Link> -
            one order, one look, head to toe. Local to Central Florida? We also offer full{" "}
            <Link href="/embroidery" className="text-brand hover:underline">custom embroidery in Ocala, FL</Link>{" "}
            with free local pickup, covering polos, jackets, and bags too.
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-3xl px-4 sm:px-6 py-16">
        <h2 className="display text-3xl sm:text-4xl text-foreground">Custom Hat FAQs</h2>
        <div className="mt-8 divide-y divide-[color:var(--line)] border-y border-line">
          {FAQS.map((f) => (
            <details key={f.q} className="group py-4">
              <summary className="flex cursor-pointer items-center justify-between gap-4 list-none">
                <span className="display text-foreground">{f.q}</span>
                <span className="text-brand text-xl transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-muted">{f.a}</p>
            </details>
          ))}
        </div>
        <div className="mt-10 text-center">
          <p className="text-muted">
            Call <a href="tel:+13524147270" className="text-brand hover:underline">352-414-7270</a> or
            email <a href="mailto:apparel@sluggerathletics.com" className="text-brand hover:underline">apparel@sluggerathletics.com</a>
          </p>
          <Link href="/team-order" className="inline-block mt-6 clip-slant bg-brand text-on-brand display text-lg px-8 py-4 hover:bg-brand-dark transition-colors">
            Start Your Hat Order
          </Link>
        </div>
      </section>
    </div>
  );
}
