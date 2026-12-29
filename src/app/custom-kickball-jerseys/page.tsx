import { LinkedAnswer, type LinkedFaq } from "@/components/linked-answer";
import { SportContact } from "@/components/sport-contact";
import css from "@/components/sport-catalog.module.css";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { leadButton, leadContainer, LeadPageLinks, TeamProductionNotes } from "@/components/lead-page-parts";
import { KICKBALL_DESIGN_URL } from "@/lib/lead-inquiries";
import { jerseyPriceCents } from "@/lib/team-order-pricing";
import { moneyFromCents } from "@/lib/customer-policy";

const title = "Custom Kickball Jerseys for Adult & Coed Teams";
const kickmatizedImage = "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/design-studio/DR-NBK9QV-2026-09-04T21-54-59-992Z-mLHOV4l3ZhovUQVxIQDpWNPrCZ18Vv.png";
const bigKickEnergyImage = "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/team-orders/nick-etsey/2026-08-27T17-58-49-238Z-big-kick-energy-mockup-p6OU56TfGRIYEvHPrTi2mOEnMzl1NH.png";
const description = "Custom kickball jerseys from $28 with team colors, names, numbers, and a free design mockup. Outfit your adult league, coed team, or tournament squad.";
export const metadata: Metadata = { title, description, alternates: { canonical: "/custom-kickball-jerseys" }, openGraph: { title, description, url: "/custom-kickball-jerseys", images: [kickmatizedImage] } };

const url = "https://sluggerathletics.com/custom-kickball-jerseys";
const kickballFaqs: LinkedFaq[] = [
  {
    q: "Can we add nicknames and sponsors?",
    a: "Yes. Include sponsor logos, player nicknames and any league rules in your free kickball design request. Check placement on the proof before ordering.",
    links: { "free kickball design request": KICKBALL_DESIGN_URL },
  },
  {
    q: "Can our coed team mix sizes?",
    a: "Yes. Each player can choose a size on the same roster. Compare a shirt that fits with the jersey size chart, and tell us if anyone needs a different cut.",
    links: { "jersey size chart": "/size-guide#jerseys" },
  },
  {
    q: "How do we collect player details?",
    a: "Use the same link you used to approve the artwork. Enter the roster or invite players to add their sizes and numbers. You can track the order in the order portal.",
    links: { "order portal": "/portal" },
  },
];

const structuredData = [
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: kickballFaqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  },
  {
    "@context": "https://schema.org",
    "@type": "Service",
    name: title,
    serviceType: "Custom kickball jerseys",
    description,
    url,
    image: "https://sluggerathletics.com/sports/teams/calesa-crushers.webp",
    provider: { "@id": "https://sluggerathletics.com/#business" },
    areaServed: { "@type": "Country", name: "United States" },
  },
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://sluggerathletics.com/" },
      { "@type": "ListItem", position: 2, name: "Team Uniforms", item: "https://sluggerathletics.com/team-uniforms" },
      { "@type": "ListItem", position: 3, name: "Custom Kickball Jerseys", item: url },
    ],
  },
];

export default function KickballPage() {
  return <div>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
    <header className={css.hero}>
      <div>
        <p className={css.eyebrow}>Adult leagues · Coed teams · Tournaments</p>
        <h1 className={css.title}>Custom kickball jerseys <br /><span>for coed teams</span></h1>
        <p className={css.intro}>From your team&apos;s inside joke to its next tournament look, make a jersey that belongs to your crew.</p>
        <p className="mt-4 text-muted">Short-sleeve crewnecks from <strong className="text-foreground">{moneyFromCents(jerseyPriceCents("Standard Crew Neck"))} per jersey</strong>. Custom artwork, team colors, names, and numbers included.</p>
        <div className={css.actions}>
          <Link href={KICKBALL_DESIGN_URL}>Start my free kickball design</Link>
          <Link href="/custom-jersey-maker">Design with AI</Link>
        </div>
        <SportContact sport="Kickball" />
        <p className="mt-4 text-sm text-muted">Free mockup · 6-piece minimum per design · Ships nationwide</p>
      </div>
      <figure className={css.scene}>
        <Image src="/sports/teams/calesa-crushers.webp" alt="Calesa Crushers kickball team in custom blue and gold Slugger gear"
          fill preload sizes="(max-width:740px) 91vw, (max-width:1500px) 42vw, 580px" style={{objectPosition: "52% 5%"}} />
      </figure>
    </header>
    <section className={css.paper} aria-labelledby="kickball-examples">
      <div className={css.inner}>
        <h2 id="kickball-examples" className="display text-3xl sm:text-4xl">Real teams. Real kickball designs.</h2>
        <p className="mt-3 max-w-2xl text-muted">Kickmatized and Big Kick Energy each brought their own team identity. Bring us yours and we’ll build a look around your name, colors, and personality.</p>
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <figure>
            <div className="relative overflow-hidden rounded-md bg-white aspect-[4/3]">
              <Image src={kickmatizedImage} alt="Kickmatized custom kickball jersey artwork" fill sizes="(max-width:640px) 92vw, 630px" className="object-contain" />
            </div>
            <figcaption className="mt-4"><h3 className="display text-2xl">Kickmatized</h3><p className="mt-2 text-sm text-muted">Real kickball team artwork. Your team gets its own custom design.</p></figcaption>
          </figure>
          <figure>
            <div className="relative overflow-hidden rounded-md bg-white aspect-[4/3]">
              <Image src={bigKickEnergyImage} alt="Big Kick Energy custom kickball jersey mockup" fill sizes="(max-width:640px) 92vw, 630px" className="object-contain" />
            </div>
            <figcaption className="mt-4"><h3 className="display text-2xl">Big Kick Energy</h3><p className="mt-2 text-sm text-muted">A custom design for this team, shown for inspiration.</p></figcaption>
          </figure>
        </div>
      </div>
    </section>
    <section className={leadContainer}><h2 className="display text-3xl sm:text-4xl">Kickball Jersey FAQs</h2><div className="mt-6 grid gap-5 md:grid-cols-3">{kickballFaqs.map((f) => (
      <article key={f.q} className="border border-line bg-steel p-5">
        <h3 className="display text-xl">{f.q}</h3>
        <p className="mt-3 text-muted"><LinkedAnswer faq={f} /></p>
      </article>
    ))}</div><p className="mt-5 text-sm text-muted">Starting price is merchandise only, plus applicable tax and Standard shipping. Premium cuts and fabrics may cost more.</p><div className="mt-4 flex flex-wrap gap-x-6"><Link href="/size-guide" className="inline-flex min-h-11 items-center text-brand underline">Check sizing</Link><Link href="/pricing" className="inline-flex min-h-11 items-center text-brand underline">See all prices</Link></div></section>
    <section className="border-y border-line bg-brand/5"><div className={leadContainer}><h2 className="display text-3xl">A themed tournament on the calendar?</h2><p className="mt-3 max-w-2xl text-muted">Go spooky, festive, or completely original. Explore seasonal inspiration, then tell us how you want to adapt it for your kickball team.</p><div className="mt-5 flex flex-wrap gap-4"><Link href="/halloween-jerseys" className={leadButton}>Halloween Jerseys</Link><Link href="/christmas-jerseys" className={leadButton}>Christmas Jerseys</Link></div></div></section>
    <TeamProductionNotes />
    <section className={`${leadContainer} text-center`}><h2 className="display text-4xl">Get your team out of plain tees.</h2><p className="mt-3 text-muted">Share your colors, estimated quantity, and next game date. We&apos;ll take it from there.</p><Link href={KICKBALL_DESIGN_URL} className={`${leadButton} mt-6`}>Start My Free Kickball Design</Link></section>
    <LeadPageLinks />
  </div>;
}
