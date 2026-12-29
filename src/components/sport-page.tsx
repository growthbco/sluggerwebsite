import { LinkedAnswer } from "@/components/linked-answer";
import { TeamEstimate } from "@/components/team-estimate";
import { SportContact } from "@/components/sport-contact";
import Link from "next/link";
import css from "./sport-catalog.module.css";
import { itemPriceCents, jerseyPriceCents } from "@/lib/team-order-pricing";
import Image from "next/image";
import { ExpandableImage } from "@/components/expandable-image";
import { baseballUniformCents, flagUniformCents, SPORT_PAGES, type SportPage } from "@/lib/sport-pages";
import { teamJerseys } from "@/lib/custom-team-catalog";
import { SERVICE_AREAS } from "@/lib/service-areas";
import { galleryPhotos } from "@/lib/gallery";
import { formatDollars, PRACTICE_JERSEY_CENTS, PRACTICE_JERSEY_PRICE } from "@/lib/pricing";
import { BASKETBALL_ADULT, BASKETBALL_YOUTH, ChartTable } from "@/components/size-charts";

const SPORT_HERO_IMAGES: Record<string, string> = {
  "custom-cheer-uniforms": "/sports/generated/cheer-sa-catalog.png",
  "custom-baseball-uniforms": "/sports/generated/baseball-sa-catalog.png",
  "custom-softball-uniforms": "/sports/generated/softball-sa-catalog.png",
  "custom-basketball-uniforms": "/sports/generated/basketball-sa-catalog.png",
  "custom-soccer-uniforms": "/sports/generated/soccer-sa-catalog.png",
  "custom-flag-football-uniforms": "/sports/generated/flag-football-sa-catalog.png",
  "custom-football-uniforms": "/sports/generated/football-sa-catalog.png",
  "custom-pickleball-shirts": "/sports/generated/pickleball-sa-catalog.png",
  "custom-volleyball-uniforms": "/sports/generated/volleyball-sa-catalog.png",
  "custom-hockey-jerseys": "/sports/generated/hockey-sa-catalog.png",
  "custom-bowling-shirts": "/sports/generated/bowling-sa-catalog.png",
};

const fieldPhotos: Record<string, { src: string; alt: string; position: string }> = {
  Baseball: { src: "/sports/teams/baseball.webp", alt: "Youth baseball pitcher in a white jersey winding up on the field", position: "48% 0%" },
  Softball: { src: "/media/DSCF2886-scaled.jpg", alt: "Softball player showing the front of a turquoise Slugger Athletics jersey", position: "50% 7%" },
  Bowling: { src: "/sports/teams/bowlBack.webp", alt: "Gutter Balls bowlers showing the team lettering on the backs of their shirts", position: "50% 14%" },
};

// Rich sport landing page: branded mockup + REAL uniform photos, deep
// sport-specific copy, pricing, bundles, FAQs (with FAQPage schema), and the
// two funnel CTAs. Shared by all /custom-<sport>-* pages.
export function SportPageTemplate({ page }: { page: SportPage }) {
  const designHref = { pathname: "/design", query: { sport: page.sport } };
  const styles = teamJerseys.filter((item) => item.sport === page.sport);
  const isCheer = page.slug === "custom-cheer-uniforms";
  const hasBasketballChart = page.slug === "custom-basketball-uniforms";
  const heroImage = page.conceptOnly ? page.mockup : SPORT_HERO_IMAGES[page.slug];
  const scene = fieldPhotos[page.sport];
  const feature = page.teamFeature;
  const [lead] = page.h1.split(/ (?=Uniforms|Jerseys|Shirts)/);
  const ending = page.h1.slice(lead.length);
  const startingPrice = page.pricing?.[0];
  const firstLabel = startingPrice?.label.replace(" (shown)", "").replace(/ from$/, "");
  const heroHighlights = isCheer
    ? ["Top + skirt sets from $120", "Top and bottom sized separately", "Youth and adult sizing", "Free custom design before ordering"]
    : [
        startingPrice ? `${firstLabel} · ${formatDollars(startingPrice.cents)}` : "Custom team pricing",
        page.conceptOnly ? "6-piece minimum per design" : "Names and numbers included",
        "Free custom design before ordering",
        "Ships nationwide",
      ];
  const real = (page.realPhotos ?? []).filter(photo => photo.src !== page.mockup);
  // These are gallery media IDs. The order of the gallery can change independently.
  const examples = page.sport === "Baseball" ? [2084, 2095, 2087, 2090, 2093]
    : page.sport === "Softball" ? [1815, 1797, 1798, 1796, 1814] : [];
  const photos = examples.flatMap(id => galleryPhotos.filter(photo => photo.id === id))
    .slice(0, Math.max(0, 5 - real.length));

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: page.h1,
      serviceType: page.h1,
      url: `https://sluggerathletics.com/${page.slug}`,
      image: `https://sluggerathletics.com${feature?.hero.file ?? heroImage ?? page.mockup}`,
      // Reference the single canonical business entity (defined sitewide in
      // layout.tsx) instead of a duplicate anonymous node - so it inherits the
      // rating, hours, and sameAs.
      provider: { "@id": "https://sluggerathletics.com/#business" },
      areaServed: [{ "@type": "City", name: "Ocala, Florida" }, { "@type": "Country", name: "United States" }],
      description: page.metaDescription,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://sluggerathletics.com/" },
        { "@type": "ListItem", position: 2, name: "Team Uniforms", item: "https://sluggerathletics.com/team-uniforms" },
        { "@type": "ListItem", position: 3, name: page.h1, item: `https://sluggerathletics.com/${page.slug}` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <header className={css.hero}>
        <div>
          <div className={css.eyebrow}>
            <Link href="/team-uniforms" className="hover:underline">Team uniforms</Link>
            <span aria-hidden="true">/</span>
            {page.sport}
          </div>
          <h1 className={css.title}>{lead}<span>{ending}</span></h1>
          <p className={css.intro}>{page.intro}</p>
          <div className={css.actions}>
            <Link href={designHref}>Get a free mockup</Link>
            <Link href="/custom-jersey-maker">Design with AI</Link>
          </div>
          <SportContact sport={page.sport} />
          <nav className={css.more} aria-label="Order information">
            <a href="#team-pricing">Team pricing</a>
            {(page.sport === "Baseball" || page.sport === "Flag Football") && <a href="#team-estimate">Team calculator</a>}
            <Link href="/pricing">All prices</Link>
            {hasBasketballChart
              ? <a href="#basketball-size-chart">Size chart</a>
              : <Link href="/size-guide">Size guide</Link>}
            <a href="#sport-faq">FAQs</a>
          </nav>
        </div>
        {feature ? (
          <figure className={css.teamLead} data-sport={page.sport}>
            <div className={`${css.scene} ${css.teamAction}`}>
              <ExpandableImage src={feature.hero.file} alt={feature.hero.alt} preload
                sizes="(max-width:740px) 91vw, (max-width:1500px) 42vw, 580px" />
            </div>
            {page.heroCaption && <figcaption>{page.heroCaption}</figcaption>}
          </figure>
        ) : scene ? (
          <figure className={css.scene}>
            <Image src={scene.src} alt={scene.alt} fill preload
              sizes="(max-width:740px) 91vw, (max-width:1500px) 42vw, 580px" style={{ objectPosition: scene.position }} />
          </figure>
        ) : (
          <figure className={css.product}>
            <Image src={heroImage ?? page.mockup} alt={page.mockupAlt ?? `Black and gold Slugger Athletics custom ${page.sport.toLowerCase()} uniform`}
              width={page.mockupDimensions?.width ?? 1024} height={page.mockupDimensions?.height ?? 1024} preload
              sizes="(max-width:740px) 370px, (max-width:1250px) 42vw, 515px" />
            {page.conceptOnly && <figcaption><strong>Design concept</strong>{page.heroCaption}</figcaption>}
          </figure>
        )}
      </header>
      <div className={css.strip}>
        <div className={css.facts}>{heroHighlights.map(line => <p key={line}>{line}</p>)}</div>
      </div>

      <div className={css.paper}>
        <div className={css.inner}>
          {/* Pricing strip */}
          <section id="team-pricing" className={css.pricing}>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="display text-2xl text-foreground">Team Pricing</h2>
              <Link href="/pricing" className={css.secondary}>Full price list</Link>
            </div>
            <div className={css.prices}>
              {(page.pricing ?? [
                { label: "Jerseys from", cents: 2800 },
                { label: "Practice shirts", cents: PRACTICE_JERSEY_CENTS },
                { label: "Hats from", cents: itemPriceCents("snapback_hat") },
                { label: "Full-button jerseys", cents: jerseyPriceCents("full") },
              ]).map((x) => (
                <div key={x.label}>
                  <strong>{formatDollars(x.cents)}</strong>
                  <p>{x.label}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-sm text-muted">
              {page.priceNote ?? "Design included · names & numbers included · same price youth to 5XL · 6-piece minimum per design (hats included)"}
            </p>
            {page.sport === "Baseball" && (
              <div className="mt-5 border-l-4 border-brand pl-4">
                <h3 className="display text-foreground">Full baseball uniforms for 12 players</h3>
                <p className="mt-1 text-foreground">
                  <strong>From {formatDollars(baseballUniformCents)} per player</strong> for a full-button jersey, pants and hat.
                  {" "}That’s <strong>from ${(12 * baseballUniformCents / 100).toLocaleString("en-US")}</strong> for 12 players before tax and shipping.
                </p>
                <p className="mt-1 text-sm text-muted">Each piece is priced separately. Already have hats? A jersey and pants come to {formatDollars(baseballUniformCents - itemPriceCents("snapback_hat"))} per player.</p>
                <Link href="/custom-jackets" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand underline underline-offset-4">
                  Match your uniforms with team warm-up jackets
                </Link>
              </div>
            )}
            {page.sport === "Flag Football" && (
              <div className="mt-5 border-l-4 border-brand pl-4">
                <h3 className="display text-foreground">Flag football uniforms for 10 players</h3>
                <p className="mt-1 text-foreground">
                  Ten jerseys cost <strong>{formatDollars(10 * itemPriceCents("flag_football_jersey"))}</strong>. Ten jerseys with matching shorts cost <strong>{formatDollars(10 * flagUniformCents)}</strong> before tax and shipping.
                </p>
                <p className="mt-1 text-sm text-muted">Choose matching shorts below to include both pieces in your design request. Send your league’s number and logo placement rules with your artwork.</p>
              </div>
            )}
            {(page.sport === "Baseball" || page.sport === "Flag Football") && (
              <TeamEstimate sport={page.sport} withKit={page.sport === "Baseball"}
                cuts={styles.map(({ slug, style, unitCents, minimum }) => ({ slug, style, unitCents, minimum }))}
                defaultSlug={page.sport === "Baseball" ? "baseball-full-button" : "flag-football-sleeveless"}
                defaultCount={page.sport === "Baseball" ? 12 : 10} />
            )}
            {page.sport !== "Baseball" && styles.length > 0 && (
              <nav aria-label="Team price estimates" className="mt-5 border-t border-line pt-4 text-sm">
                <p className="text-foreground">See a finished order and calculate your team’s subtotal.</p>
                <div className={css.more}>
                  {styles.map((item) => <Link key={item.slug} href={item.path} className="text-brand hover:underline">
                    {item.name}
                  </Link>)}
                </div>
              </nav>
            )}
          </section>

          {page.conceptOnly ? (
            <section className={css.section}>
              <h2 className="display text-3xl text-foreground">Plan Your Team Order</h2>
              <div className="mt-5 grid gap-6 sm:grid-cols-2">
                {page.buyingGuide?.map(({ title, body }) => (
                  <div key={title}>
                    <h3 className="display text-lg text-foreground">{title}</h3>
                    <p className="mt-2 text-muted">{body}</p>
                  </div>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm">
                <Link href="/size-guide" className="text-brand hover:underline">View the size guide</Link>
                <Link href="/team-stores" className="text-brand hover:underline">Explore team stores</Link>
                <Link href="/shipping" className="text-brand hover:underline">Production and shipping</Link>
              </div>
            </section>
          ) : (
            <section className={css.section}>
              <h2 className="display text-3xl text-foreground">{feature ? `${feature.name} ${page.sport}` : isCheer ? "Recent Cheer Designs" : "Real Uniforms, Real Teams"}</h2>
              {feature ? (
                <>
                  <div className={css.teamPhotos} data-sport={page.sport}>
                    {feature.details.map((photo) => (
                      <figure key={photo.file}>
                        <div>
                          <ExpandableImage src={photo.file} alt={photo.alt} sizes="(max-width:650px) 91vw, (max-width:1450px) 45vw, 650px" />
                        </div>
                        <figcaption>{photo.caption}</figcaption>
                      </figure>
                    ))}
                  </div>
                  <h3 className="display mt-10 text-2xl text-foreground">{page.sport} design examples</h3>
                </>
              ) : <p className="mt-2 text-muted">
                {isCheer
                  ? "Explore sideline and competition looks, then we’ll rebuild your favorite direction in your team’s colors."
                  : `Our Slugger-styled ${page.sport.toLowerCase()} mockup - and real gear we have produced.`}
              </p>}
              <div className={css.gallery}>
                {(scene || feature) && heroImage && (
                  <div>
                    <ExpandableImage src={heroImage} alt={`Black and gold Slugger Athletics custom ${page.sport.toLowerCase()} uniform`} imgClassName="object-contain" />
                    <span>Design concept</span>
                  </div>
                )}
                <div>
                  <ExpandableImage src={page.mockup} alt={`${page.h1} - Slugger Athletics mockup`} />
                  <span>Slugger style</span>
                </div>
                {page.sport === "Volleyball" && ["NextGen", "Alumni"].map(name => (
                  <div key={name}>
                    <ExpandableImage src={`/home/${name.toLowerCase()}.webp`} alt={`${name} volleyball jersey design proof`} imgClassName="object-contain" />
                    <span>Design proof</span>
                  </div>
                ))}
                {page.sport === "Hockey" && (
                  <div>
                    <ExpandableImage src="/sports/teams/hockey-all-night-grooves.webp" alt="All Night Grooves hockey jersey" />
                    <span>Team jersey</span>
                  </div>
                )}
                {real.map((rp) => (
                  <div key={rp.src}>
                    <ExpandableImage src={rp.src} alt={rp.alt} />
                    <span>Made by us</span>
                  </div>
                ))}
                {photos.map((ph) => (
                  <div key={ph.id}>
                    <ExpandableImage src={ph.file}
                      alt={page.sport === "Baseball" ? ph.alt : `${ph.alt} - custom ${page.sport.toLowerCase()} gear by Slugger Athletics`}
                      unoptimized={page.sport !== "Baseball"}
                      sizes={page.sport === "Baseball" ? "(max-width: 740px) 45vw, (max-width: 1024px) 31vw, 285px" : undefined}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-3 text-sm">
                <Link href="/gallery" className="text-brand hover:underline">See the full gallery</Link>
              </p>
            </section>
          )}

          {(page.sport === "Baseball" || page.sport === "Softball") && (
            <Link href="/halloween-jerseys" className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-5">
              <span><strong>Playing a Halloween tournament?</strong> Give your team a custom seasonal look.</span>
              <span className={css.secondary}>Explore Halloween jerseys</span>
            </Link>
          )}
        </div>
      </div>

      <div className={css.inner}>
        <section className="mt-12 grid items-start gap-8 lg:grid-cols-2">
          <div>
            <h2 className="display text-3xl text-foreground">{page.sport} Gear We Make</h2>
            <div className="mt-5 space-y-4">
              {page.deepDive.map((para, i) => (
                <p key={i} className="text-foreground/85 leading-relaxed">{para}</p>
              ))}
              {page.slug === "custom-football-uniforms" && (
                <p className="text-foreground/85 leading-relaxed">
                  Will players wear shoulder pads? Include the age group and fit you need when you{" "}
                  <Link href={designHref} className="text-brand hover:underline">request a free football design</Link>.
                  For a sleeveless compression shirt, see our{" "}
                  <Link href="/custom-flag-football-uniforms" className="text-brand hover:underline">flag football uniforms</Link>.
                </p>
              )}
              {page.slug === "custom-softball-uniforms" && (
                <p className="text-foreground/85 leading-relaxed">
                  Ordering for youth and adult players? Compare the{" "}
                  <Link href="/size-guide#jerseys" className="text-brand hover:underline">standard jersey measurements</Link> and{" "}
                  <Link href="/size-guide#pants" className="text-brand hover:underline">pants inseams</Link>.
                  List the cuts your players want when you{" "}
                  <Link href={designHref} className="text-brand hover:underline">request a free softball design</Link>.
                </p>
              )}
              {page.slug === "custom-pool-shirts" && (
                <p className="text-foreground/85 leading-relaxed">
                  Choosing between Dri-Fit and Pin-Dot for your polos?{" "}
                  <Link href="/jersey-samples#sample-request" className="text-brand hover:underline">Ask which samples are available</Link>{" "}
                  or send your league’s collar requirements with your{" "}
                  <Link href={designHref} className="text-brand hover:underline">free pool shirt design request</Link>.
                </p>
              )}
              {page.slug === "custom-dart-shirts" && (
                <p className="text-foreground/85 leading-relaxed">
                  Playing in a crew neck? Check the{" "}
                  <Link href="/size-guide#jerseys" className="text-brand hover:underline">jersey size chart</Link>.
                  If your event requires a collar, choose a polo when you{" "}
                  <Link href={designHref} className="text-brand hover:underline">request a free dart shirt design</Link>.
                </p>
              )}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-5">
            {page.offerings.map((o) => (
              <div key={o.t} className="border-t border-line pt-4">
                <h3 className="display text-lg text-foreground">{o.t}</h3>
                {page.sport === "Baseball" && o.t === "Every Jersey Style" ? (
                  <p className="mt-1.5 text-sm text-muted">
                    See finished {styles.map((style, index) => (
                      <span key={style.slug}>{index === 0 ? "" : index === styles.length - 1 ? " and " : ", "}
                        <Link prefetch={false} href={style.path} className="underline underline-offset-2">{style.style.toLowerCase()}</Link>
                      </span>
                    ))} baseball jerseys. Two-button and quarter-zip styles are also available with fully sublimated artwork.
                  </p>
                ) : <p className="mt-1.5 text-sm text-muted">{o.d}</p>}
              </div>
            ))}
          </div>
        </section>

        {hasBasketballChart && (
          <section id="basketball-size-chart" className="mt-14 scroll-mt-32">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="display text-3xl text-foreground">Youth &amp; Adult Basketball Size Chart</h2>
                <p className="mt-2 max-w-2xl text-muted">Measure a well-fitting jersey across the chest 1&quot; below the armhole, then from the highest shoulder point to the bottom hem.</p>
              </div>
              <Link href="/size-guide#basketball" className="text-sm text-brand hover:underline">View full size guide</Link>
            </div>
            <div className="mt-5 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="display text-sm text-brand mb-2">Youth</h3>
                <ChartTable headers={["Size", "Width", "Length"]} rows={BASKETBALL_YOUTH} />
              </div>
              <div>
                <h3 className="display text-sm text-brand mb-2">Adult</h3>
                <ChartTable headers={["Size", "Width", "Length"]} rows={BASKETBALL_ADULT} />
              </div>
            </div>
          </section>
        )}

        {/* FAQs */}
        <section id="sport-faq" className="mt-12 scroll-mt-28">
          <h2 className="display text-3xl text-foreground">{page.sport} Ordering FAQs</h2>
          <div className={css.questions}>
            {page.faqs.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p><LinkedAnswer faq={f} /></p>
              </details>
            ))}
          </div>
        </section>

        {page.sport === "Bowling" && (
          <nav aria-label="Bowling order help" className="mt-6 flex flex-wrap gap-5 text-sm text-brand">
            <Link href="/jersey-samples" className="hover:underline">Request a shirt sample</Link>
            <Link href="/shipping" className="hover:underline">Check production and shipping</Link>
            <Link href="/portal" className="hover:underline">Open the Order Portal</Link>
          </nav>
        )}

        {/* Keyword-anchor interlinks: every sport page links its siblings,
            the city pages, and the core product pages. */}
        <section className="mt-14">
          <h2 className="display text-2xl text-foreground">More Custom Gear</h2>
          <div className={css.linkGrid}>
            {SPORT_PAGES.filter((p) => p.slug !== page.slug).map((p) => (
              <Link key={p.slug} href={`/${p.slug}`} className="text-brand hover:underline">
                {p.h1}
              </Link>
            ))}
            <Link href="/custom-kickball-jerseys" className="text-brand hover:underline">Custom Kickball Jerseys</Link>
            <Link href="/custom-sublimated-jerseys" className="text-brand hover:underline">Custom Sublimated Jerseys</Link>
            <Link href="/custom-practice-jerseys" className="text-brand hover:underline">Custom Practice Jerseys ({PRACTICE_JERSEY_PRICE})</Link>
            <Link href="/custom-hats" className="text-brand hover:underline">Custom Embroidered Hats</Link>
            <Link href="/hype-chains" className="text-brand hover:underline">Custom Hype Chains</Link>
          </div>
          <p className="mt-4 text-sm text-muted">
            Serving{" "}
            {SERVICE_AREAS.map((a, i) => (
              <span key={a.slug}>
                <Link href={`/custom-uniforms/${a.slug}`} className="text-brand hover:underline">
                  custom uniforms in {a.city}
                </Link>
                {i < SERVICE_AREAS.length - 1 ? ", " : ""}
              </span>
            ))}{" "}
            - and teams nationwide.
          </p>
        </section>

        {/* Local + CTA */}
        <section className="mt-14 max-w-3xl">
          <h2 className="display text-3xl text-foreground">{page.sport} Teams, Local and Nationwide</h2>
          <p className="mt-3 text-muted">{page.localBody}</p>
          <p className="mt-2 text-muted"><Link href="/team-uniforms" className="text-brand hover:underline">Team uniforms for all sports</Link> · Ocala, FL · Ships Nationwide</p>
          <div className={css.actions}>
            <Link href={designHref}>
              Get Your Free {page.sport} Design
            </Link>
            <a href="sms:+13524147270">Text (352) 414-7270</a>
          </div>
        </section>
      </div>
    </div>
  );
}
