import Link from "next/link";
import Image from "next/image";
import { galleryPhotos, allMedia } from "@/lib/gallery";
import { ReviewsSection } from "@/components/reviews-section";
import { FAQS as SITE_FAQS } from "@/lib/faqs";
import styles from "./home-sections.module.css";

/* "Elevate Your Game" - feature section carried over from the current site. */
const ELEVATE_BENEFITS = [
  { t: "Quick Turnaround Times", d: "Meet tight deadlines with our efficient production and delivery." },
  { t: "Hassle-Free Order Management", d: "A smooth process from design to delivery, with easy reorders and adjustments." },
  { t: "Snug-Fit Necklines", d: "No more loose collars - our necklines stay in place during intense play." },
];

export function ElevateSection() {
  // A clear, uniform-highlighting action shot (not the fence photo).
  const photo =
    allMedia.find((m) => /dscf3242/i.test(m.file))?.file ??
    allMedia.find((m) => /dscf3009/i.test(m.file))?.file ??
    galleryPhotos[0]?.file;

  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-20 grid md:grid-cols-2 gap-10 lg:gap-14 items-center">
      {photo && (
        <div className="relative aspect-[4/5] overflow-hidden rounded-lg border border-line">
          <Image src={photo} alt="Slugger Athletics player at bat" fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover" unoptimized />
        </div>
      )}
      <div>
        <h2 className="display text-4xl sm:text-5xl text-foreground leading-[0.95]">
          Elevate Your Game,<br />Gear Up with <span className="text-brand">Passion</span>
        </h2>
        <p className="mt-5 text-lg text-muted max-w-md">
          We outfit teams with gear that matches their ambition and drive. Our
          uniforms are designed to enhance performance and team identity.
        </p>
        <ul className="mt-8 space-y-5">
          {ELEVATE_BENEFITS.map((b) => (
            <li key={b.t} className="flex gap-4">
              <span className="shrink-0 grid place-items-center h-9 w-9 rounded-full bg-brand text-on-brand text-sm">✓</span>
              <span>
                <span className="display text-foreground">{b.t}</span>
                <span className="block text-muted text-sm mt-0.5">{b.d}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* The ordering system is a real differentiator: most competitors still run on
 * email chains and spreadsheets. Spell out what's automated so new customers
 * see the benefit before they ever place an order. */
const SYSTEM_FEATURES = [
  {
    t: "Free Design Proofs, Online",
    d: "Watch your design come together on a live status page. Request changes, message your designer with photos, and approve the final proof right from your phone.",
  },
  {
    t: "Player Self-Entry Rosters",
    d: "Share one link and every player enters their own name, number, and size. Have a roster already? Snap a photo or upload a spreadsheet and our AI fills it in for you to confirm.",
  },
  {
    t: "AI-Checked Print Files",
    d: "Before anything prints, our AI cross-checks every name, number, and size on the print file against your roster. Typos get caught before they reach the field - what you approve is what you get.",
  },
  {
    t: "Pay Online, Your Way",
    d: "Standard orders can start with a 50% deposit. Rush orders are paid in full before production so nothing delays shipment.",
  },
  {
    t: "Controlled Add-Ons",
    d: "Rosters lock when the deposit is paid. Late additions are placed as separately priced add-ons so every change stays visible and production-ready.",
  },
  {
    t: "Track It All Season",
    d: "Live order tracking from production to your door, plus private team stores so players and fans can grab gear whenever they want.",
  },
];

export function SystemSection() {
  return (
    <section id="how-it-works" className={styles.dark} aria-labelledby="ordering-title">
      <div className={styles.split}>
        <div>
          <span className={styles.eyebrow}>How it works</span>
          <h2 id="ordering-title">A smarter way to order team gear</h2>
          <p>Approve the mockup on your phone, share one roster link and track your order through delivery.</p>
          <div className={styles.actions}>
            <Link href="/design">Get a free design</Link>
            <Link href="/team-order">Start a team order</Link>
          </div>
        </div>
        <div className={styles.answers}>
          {SYSTEM_FEATURES.map((f) => (
            <details key={f.t}>
              <summary>{f.t}</summary>
              <p>{f.d}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Reviews() {
  return (
    <section className={styles.reviews} aria-labelledby="team-reviews">
      <ReviewsSection />
    </section>
  );
}

export function SocialGrid() {
  const photos = galleryPhotos.slice(0, 12);
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-20">
      <div className="flex items-end justify-between gap-4">
        <div>
          <span className="display text-brand text-sm">On The Field</span>
          <h2 className="display text-3xl sm:text-4xl text-foreground mt-1">@sluggerathletics</h2>
        </div>
        <a
          href="https://www.instagram.com/sluggerathletics/"
          target="_blank"
          rel="noopener noreferrer"
          className="display text-sm text-muted hover:text-foreground"
        >
          Follow us
        </a>
      </div>
      <div className="mt-8 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        {photos.map((m) => (
          <div key={m.id} className="relative aspect-square overflow-hidden bg-steel border border-line group">
            <Image
              src={m.file}
              alt={m.alt || "Slugger Athletics team"}
              fill
              sizes="(max-width: 640px) 33vw, 16vw"
              className="object-cover transition-transform duration-300 group-hover:scale-105"
              unoptimized
            />
          </div>
        ))}
      </div>
    </section>
  );
}

export function AboutBand() {
  const photo = galleryPhotos[1]?.file ?? galleryPhotos[0]?.file;
  return (
    <section className={styles.dark} aria-labelledby="about-slugger">
      <div className={styles.split}>
        {photo && (
          <div className={styles.teamPhoto}>
            <Image src={photo} alt="Slugger Athletics gear in action" fill sizes="(max-width: 760px) 91vw, 42vw" className="object-cover" />
          </div>
        )}
        <div>
          <span className={styles.eyebrow}>Slugger Athletics · Ocala, Florida</span>
          <h2 id="about-slugger">More than a uniform supplier</h2>
          <p>
            We design every team&apos;s look, coordinate the production details, and
            keep the order visible from proof through final shipment. From private
            roster links to full uniform programs, the process stays in one place.
          </p>
          <ul className={styles.benefits}>
            {["Material and style confirmed before payment", "Free in-house design proofs", "Confirmed rush service from $100 ($150 for 50+ pieces)", "Real people, real customer support"].map((b) => (
              <li key={b}><span aria-hidden="true">✓</span>{b}</li>
            ))}
          </ul>
          <Link className={styles.textLink} href="/about">About Slugger</Link>
        </div>
      </div>
    </section>
  );
}

const HOME_FAQ_QUESTIONS = new Set([
  "How do I place a team order?",
  "Is there a minimum order?",
  "How long does production take?",
  "How does sizing work?",
  "Does the three-week turnaround include shipping?",
  "Can we check sizing and fabric before ordering?",
  "Do you really design for free?",
]);
const FAQS = SITE_FAQS.filter((faq) => HOME_FAQ_QUESTIONS.has(faq.q));

// FAQPage schema so Google AI Overviews / ChatGPT / Perplexity can pull these
// Q&As directly from the homepage (a top AI-search landing page).
const FAQ_JSONLD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

export function FaqTeaser() {
  return (
    <section id="faq" className={styles.split} aria-labelledby="home-questions">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_JSONLD) }} />
      <div>
        <h2 id="home-questions">Frequently asked questions</h2>
        <div className={styles.help}>
          <Link href="/faq" className={styles.textLink}>All FAQs</Link>
          <Link href="/contact" className={styles.textLink}>Contact us</Link>
        </div>
      </div>
      <div className={styles.answers}>
        {FAQS.map((f) => (
          <details key={f.q}>
            <summary>{f.q}</summary>
            <p>{f.a}{f.link && <> <Link href={f.link.href} className={styles.textLink}>{f.link.label}</Link></>}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
