import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import css from "@/components/sport-catalog.module.css";
import { InfoPage } from "@/components/info-page";
import { SPORT_PAGES } from "@/lib/sport-pages";
import { JACKETS_PAGE, HOODIES_PAGE } from "@/lib/outerwear-pages";
import { SERVICE_AREAS } from "@/lib/service-areas";
import { formatDollars } from "@/lib/pricing";
import { jerseyPriceCents } from "@/lib/team-order-pricing";
import { minPiecesForItems } from "@/lib/order-items";

const title = "Custom Team Uniforms & Jerseys in Ocala, FL";
const description = `Custom team jerseys from ${formatDollars(jerseyPriceCents("crew"))} with names, numbers and a free proof. Compare styles, plan your roster and order from Ocala, FL for nationwide delivery.`;
const image = "/sports/generated/baseball-sa-catalog.png";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", url: "/team-uniforms", title, description, siteName: "Slugger Athletics", images: [{ url: image, alt: "Custom baseball uniform and cap" }] },
  twitter: { card: "summary_large_image", title, description, images: [image] },
  keywords: [
    "custom team uniforms Ocala",
    "custom jerseys Ocala FL",
    "sublimated jerseys Florida",
    "softball uniforms Ocala",
    "baseball uniforms Central Florida",
    "travel baseball uniforms",
    "custom sports uniforms",
  ],
  alternates: { canonical: "/team-uniforms" },
};

// Real local teams we outfit - genuine proof, and the team names double as
// local search terms parents actually type.
const LOCAL_TEAMS = [
  {
    name: "Mamba Baseball",
    img: "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/design-proofs/mamba-black-sleeves.jpg",
  },
  {
    name: "Triboro Troopers 8U",
    img: "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/design-proofs/WhatsApp%20Image%202026-07-17%20at%203.18.29%20AM-HdruBSEPe7bd6M2uwDXaeFaOM36tEp.jpeg",
  },
  {
    name: "Monstars",
    img: "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/design-proofs/WhatsApp%20Image%202026-07-23%20at%205.26.59%20PM-OmUPtSTb63A3zDG8ii8U0AkJLzC8li.jpeg",
  },
];

const TEAM_SPORT_IMAGES: Record<string, string> = {
  Baseball: "/sports/teams/baseball-forge.webp",
  Softball: "/sports/teams/softball-six-sigma.webp",
  Basketball: "/sports/teams/basketball-wild-pack.webp",
  Soccer: "/sports/teams/soccer-verde-cotalo.webp",
  "Flag Football": "/styles/flag-football-1.jpg",
  Football: "/sports/teams/football-palms.jpg",
  Volleyball: "/home/alumni.webp",
  Hockey: "/sports/teams/hockey-all-night-grooves.webp",
  Bowling: "/sports/teams/bowling-misfits.webp",
  Cheer: "/products/cheer/azalea-rhinestone-cheer.png",
};

function SportDirectory() {
  const items = [...SPORT_PAGES, {
    sport: "Kickball", slug: "custom-kickball-jerseys", h1: "Custom Kickball Jerseys",
    mockup: "/sports/teams/crushers-medals.webp", pricing: [{ label: "Crew-neck jersey", cents: jerseyPriceCents("crew") }],
  }].sort((a, b) => a.sport.localeCompare(b.sport));

  return (
    <section id="sports" aria-labelledby="all-team-sports" className={css.paper}>
      <div className={css.inner}>
        <h2 id="all-team-sports" className="display">Team Uniforms by Sport</h2>
        <p className="mt-3 max-w-2xl text-muted">One consistent ordering process, whether you need a single jersey style or a complete program across multiple teams.</p>
        <div className={css.directory}>
          {items.map(item => {
            const example = item.pricing?.[0];
            const src = TEAM_SPORT_IMAGES[item.sport] ?? item.mockup;
            return (
              <Link key={item.slug} href={`/${item.slug}`} prefetch={false}>
                <div className={css.tile}>
                  <Image src={src} alt={item.h1} fill sizes="(max-width:740px) 45vw, (max-width:900px) 30vw, (max-width:1450px) 22vw, 315px"
                    style={{objectFit: src.endsWith("/crushers-medals.webp") ? "cover" : "contain"}} />
                </div>
                <strong>{item.sport}</strong>
                {example && <small>{example.label.replace(" (shown)", "")} {formatDollars(example.cents)}</small>}
              </Link>
            );
          })}
        </div>
        <div className={css.directoryPrompt}>
          <strong>Don’t see your sport?</strong>
          <p>Tell us what your team needs and we’ll build the uniform around it.</p>
          <Link href="/design" className={css.secondary}>Start a free design</Link>
        </div>
        <h2 className="mt-12 display">Team Jackets &amp; Hoodies</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {[JACKETS_PAGE, HOODIES_PAGE].map((page) => (
            <Link key={page.slug} href={`/${page.slug}`} className="flex items-center gap-4 rounded-md overflow-hidden bg-white hover:underline">
              <Image src={page.hero.src} alt="" width={124} height={124} className="h-24 w-24 shrink-0 sm:h-32 sm:w-32" />
              <span className="pr-4 display text-xl">{page.headline}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function TeamUniformsPage() {
  return (
    <>
      <InfoPage
        afterHero={<SportDirectory />}
        eyebrow="Custom Team Uniforms · Ocala, FL"
        h1="Custom Team Uniforms in Ocala for Every Sport"
        intro={
          <>
            Fully custom uniforms and sublimated jerseys for baseball, softball, basketball,
            cheer, football, and more. Designed free in Ocala and shipped nationwide, with
            jerseys starting at <strong className="text-foreground">{formatDollars(jerseyPriceCents("crew"))}</strong> and names,
            numbers, and unlimited colors included.{" "}
            <a href="/pricing" className="text-brand hover:underline">See the full price list</a> or <a href="#sports" className="text-brand hover:underline">shop by sport</a>.
          </>
        }
        heroImages={[
          { src: "/sports/generated/baseball-sa-catalog.png", alt: "Custom black and gold baseball uniform", label: "Baseball" },
          { src: "/sports/generated/basketball-sa-catalog.png", alt: "Custom black and gold basketball uniform", label: "Basketball" },
          { src: "/sports/generated/cheer-sa-catalog.png", alt: "Custom black and gold cheer uniform", label: "Cheer" },
          { src: "/sports/generated/flag-football-sa-catalog.png", alt: "Custom black and gold flag football uniform", label: "Flag Football" },
        ]}
        heroHighlights={[
          `Jerseys from ${formatDollars(jerseyPriceCents("crew"))}`,
          "Free custom design before ordering",
          "Names and numbers included",
          "Three-week standard production",
        ]}
        primaryCta={{ href: "/design", label: "Get a Free Design" }}
        secondaryCta={{ href: "/team-order", label: "Start a Team Order" }}
        offeringsTitle="Full Uniform Programs"
        offeringsBlurb="Outfit your whole roster - jerseys are our specialty, and we round out the kit."
        offerings={[
          { t: "Custom Jerseys", d: "Fully sublimated jerseys in any color, pattern, or theme - crew, two-button, full-button, and quarter-zip styles." },
          { t: "Travel Ball Programs", d: "Baseball jerseys, pants and hats are priced separately. Send us your player count and home and away choices for a team quote." },
          { t: "Pants, Hats & Extras", d: "Matching pants, in-house embroidered hats, hoodies, and custom socks to complete the kit." },
          { t: "Team Rosters", d: "Collect names, numbers and sizes for your team with one shared roster link." },
        ]}
        bodyTitle="From a Picture to a Team Order"
        body={
          <>
            <p>
              Already have a jersey picture from ChatGPT, a sketch or a previous season’s photo?{" "}
              <Link href="/design" className="text-brand hover:underline">Upload it for a free design proof</Link>.
              Include your sport, shirt style, colors, estimated quantity and the date you need the uniforms in hand.
              Send original logos if you have them and tell us what to keep or change.
            </p>
            <p>
              Compare the front, back and sleeves on the proof. Check sponsor placement, spelling and colors.
              If you need a different look for a goalie, a coach or another division, list the quantities separately.
              You can also <Link href="/jersey-samples" className="text-brand hover:underline">request a jersey sample</Link> to check the fabric and fit. We’ll confirm sample cost and availability first.
            </p>
          </>
        }
        faq={[
          {
            q: "Can we order the same design in different team colors?",
            a: `Yes. Send a count for each version, including any separate coach shirts. We’ll confirm which pieces count toward each minimum. Custom jerseys start at ${minPiecesForItems(["jersey"])} pieces per design. Cheer uniforms require ${minPiecesForItems(["cheer_uniform"])} sets.`,
            links: { "Cheer uniforms": "/custom-cheer-uniforms" },
          },
          {
            q: "Will every jersey have the name and number in the mockup?",
            a: "The proof shows the lettering and placement. The roster on your approval page tells us what to print. Check each name, number and size before paying. If you need a change after submitting the roster, contact us right away.",
            links: { "contact us": "/contact" },
          },
          {
            q: "How do parents choose a size?",
            a: "Lay a jersey that fits flat and compare its chest width and length with the size guide for your sport. You can share the roster link with parents so they can enter each player’s size.",
            links: { "size guide": "/size-guide" },
          },
          {
            q: "Can I see a proof before paying the deposit?",
            a: "Yes. Request a free design proof and check the shirt style, quantities and roster before paying. Standard team orders can start with a 50% deposit. Confirmed Rush orders require full payment.",
            links: { "free design proof": "/design" },
          },
          {
            q: "If the first game is in three weeks, will the uniforms arrive in time?",
            a: "Standard production takes about three weeks after final proof approval, roster submission and deposit. Allow extra time for shipping. Send your deadline and destination before ordering so we can check Rush availability. Carrier delivery dates are estimates.",
            links: { shipping: "/shipping", "Send your deadline and destination": "/contact" },
          },
        ]}
        exampleCategory="uniforms"
        exampleTitle="Recent Custom Uniforms"
        exampleAltSuffix=" - custom team uniforms Ocala FL"
        localTitle="Team Uniforms Near You in Central Florida"
        localBody={
          <>
            Based in Ocala, we outfit teams, leagues, schools, and travel ball clubs throughout
            Marion County and Central Florida - including{" "}
            {SERVICE_AREAS.map((a, i) => (
              <span key={a.slug}>
                <Link href={`/custom-uniforms/${a.slug}`} className="text-brand hover:underline">{a.city}</Link>
                {i < SERVICE_AREAS.length - 1 ? ", " : ""}
              </span>
            ))}
            . For <strong className="text-foreground">custom team uniforms in Ocala</strong>, you can{" "}
            <Link href="/contact" className="text-brand hover:underline">ask about local pickup</Link>.
            If you want matching{" "}
            <Link href="/custom-hats" className="text-brand hover:underline">embroidered hats</Link>,
            send the logo and hat count with your jersey request so we can confirm the minimum and price.
          </>
        }
        jsonLd={{
          "@context": "https://schema.org",
          "@type": "Service",
          serviceType: "Custom Team Uniforms & Jerseys",
          url: "https://sluggerathletics.com/team-uniforms",
          provider: { "@id": "https://sluggerathletics.com/#business" },
          areaServed: [
            { "@type": "Country", name: "United States" },
            { "@type": "City", name: "Ocala, Florida" },
            ...SERVICE_AREAS.map((a) => ({ "@type": "City", name: `${a.city}, Florida` })),
          ],
          description,
        }}
      />

      {/* Local proof: real teams in real Slugger uniforms. */}
      <section className={css.inner}>
        <h2 className="display text-3xl sm:text-4xl text-foreground">Local Teams We Outfit</h2>
        <p className="mt-2 text-muted max-w-2xl">
          Real Central Florida teams in uniforms we designed and produced - travel ball to rec league.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {LOCAL_TEAMS.map((t) => (
            <figure key={t.name} className="overflow-hidden rounded-md">
              <div className="relative aspect-[4/3] bg-white">
                <Image src={t.img} alt={`${t.name} custom uniforms by Slugger Athletics`} fill sizes="(max-width: 640px) 100vw, 33vw" className="object-contain" unoptimized />
              </div>
              <figcaption className={css.teamName}>{t.name}</figcaption>
            </figure>
          ))}
        </div>
      </section>
    </>
  );
}
