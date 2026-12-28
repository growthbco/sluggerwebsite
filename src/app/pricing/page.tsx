import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import css from "@/components/shopping.module.css";
import { ExpandableImage } from "@/components/expandable-image";
import { PRICE_LIST, BUNDLES, BUNDLE_UPGRADE_NOTE, formatDollars } from "@/lib/pricing";
import {
  PRIORITY_PRODUCTION_COPY,
  RUSH_PRODUCTION_COPY,
  SHIPPING_TIMING_COPY,
  STANDARD_PRODUCTION_COPY,
} from "@/lib/customer-policy";

export const metadata: Metadata = {
  title: "2026 Pricing - Custom Jerseys, Uniforms & Team Gear",
  description: "Custom crew jerseys from $28, standard full-button jerseys $35, bowling camp collars $42 and embroidered hats from $30. See per-item prices and minimums.",
  openGraph: {
    url: "/pricing", type: "website", siteName: "Slugger Athletics",
    title: "Team Uniform Prices | Slugger Athletics",
    description: "Compare team jersey cuts, hat prices and minimum quantities. Design proof included.",
    images: ["/sports/generated/baseball-sa-catalog.png"],
  },
  twitter: { card: "summary_large_image", title: "Team Uniform Prices | Slugger Athletics", description: "Compare prices by item and get a free design proof.", images: ["/sports/generated/baseball-sa-catalog.png"] },
  alternates: { canonical: "/pricing" },
};

function priceNote(item: string, note: string) {
  const option = item === "Round-Neck Jersey"
    ? { pattern: /\bpickleball\b/, href: "/custom-pickleball-shirts" }
    : item === "Bowling Shirt (full-button)"
      ? { pattern: /\bbowling shirt\b/, href: "/custom-bowling-shirts" }
      : null;
  if (!option) return note;
  const match = option.pattern.exec(note);
  if (!match) return note;
  return (
    <>
      {note.slice(0, match.index)}
      <Link href={option.href} className={css.textLink}>{match[0]}</Link>
      {note.slice(match.index + match[0].length)}
    </>
  );
}

// Derive both the summary and the style comparisons from the full price list.
const [jerseys, ...otherGroups] = PRICE_LIST;
const cuts = [
  { name: "Crew Neck", item: "Round-Neck Jersey", img: "/styles/crew.jpg" },
  { name: "V-Neck", item: "V-Neck Jersey", img: "/styles/v-neck-sa.jpg" },
  { name: "Two-Button", item: "Two-Button Jersey", img: "/styles/two-button-sa.jpg" },
  { name: "Full-Button", item: "Full-Button Jersey", img: "/styles/full-button.jpg" },
  { name: "Quarter-Zip", item: "Quarter-Zip Jersey", img: "/styles/quarter-zip.jpg" },
];
const examples = [
  { label: "Crew neck", item: cuts[0].item, note: "Per jersey", file: "baseball", alt: "Black and gold custom baseball jersey, pants, and cap by Slugger Athletics", target: "jersey-styles" },
  { label: "Basketball", item: "Reversible Basketball Uniform", note: "Reversible kit", file: "basketball", alt: "Black and gold custom basketball uniform by Slugger Athletics" },
  { label: "Cheer", item: "Cheer Uniform (Set)", note: "Per set", file: "cheer", alt: "Black and gold custom cheer uniform by Slugger Athletics" },
];
function anchor(label: string) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
function jerseyPrice(item: string) {
  const row = jerseys.rows.find(row => row.item === item);
  return row ? formatDollars(row.priceCents) : "Ask us";
}

function PriceTable({ group, rows }: (typeof PRICE_LIST)[number]) {
  return (
    <section className={css.priceGroup} id={anchor(group)}>
      <h2 className={css.minor}>{group}</h2>
      <dl>
        {rows.map(({item, note, priceCents}) => (
          <div key={item} id={anchor(item)}>
            <dt>{item}{note && <p>{priceNote(item, note)}</p>}</dt>
            <dd>{formatDollars(priceCents)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function PricingPage() {
  return (
    <div className={css.shop}>
      <header className={`${css.wrap} ${css.mast}`}>
        <div>
          <p className={css.kicker}>Team uniforms &amp; gear</p>
          <h1 className={css.title}>Simple, Flat <span>2026 Pricing</span></h1>
          <p className={css.intro}>
            Custom design is included in every price. Order at least 6 custom jerseys
            or embroidered hats per design, or 12 sets for cheer. Mix youth and adult sizes.
          </p>
          <div className={css.actions}>
            <Link className={css.gold} href="/design">Get a free mockup</Link>
            <Link className={css.outline} href="/contact">Get a team quote</Link>
          </div>
        </div>
        <div className={css.priceShortcuts} aria-label="Examples of custom Slugger Athletics uniforms">
          {examples.map(({ label, item, note, file, alt, target }) => (
            <a key={item} href={`#${target ?? anchor(item)}`}>
              <Image src={`/sports/generated/${file}-sa-catalog.png`} alt={alt} width={96} height={96} sizes="(max-width: 800px) 28vw, 96px" />
              <span>{label}<small>{note}</small></span>
              <strong>{jerseyPrice(item)}</strong>
            </a>
          ))}
        </div>
      </header>
      <div className={css.jumps}>
        <nav className={css.wrap} aria-label="Jump to prices">
          <a href="#jersey-styles">Jersey styles</a>
          <a href="#softball-bundles">Softball bundles</a>
          {PRICE_LIST.map(({group}) => <a key={group} href={`#${anchor(group)}`}>{group}</a>)}
        </nav>
      </div>

      <div className={css.paper}>
        <div className={css.wrap}>
          <section className={css.block} id="jersey-styles">
            <h2 className={css.sectionTitle}>Jersey Styles</h2>
            <p className={css.deck}>
              Compare standard <Link href="/custom-baseball-uniforms" className={css.textLink}>baseball</Link> and softball jersey cuts with sublimated artwork, names and numbers included.
              The standard full-button jersey is $35. The microfiber bowling shirt with a camp collar is $42.
              Tap a style to see it up close.
            </p>
            <div className={css.cuts}>
              {cuts.map(({name, item, img}) => (
                <figure key={name}>
                  <div>
                    <ExpandableImage src={img} alt={`Custom ${name} jersey by Slugger Athletics`} sizes="(max-width: 650px) 45vw, (max-width: 1000px) 30vw, 18vw" />
                  </div>
                  <figcaption>{name}<strong>{jerseyPrice(item)}</strong></figcaption>
                </figure>
              ))}
            </div>
            <p className={css.deck}>
              Baseball jerseys, pants and hats are priced separately. Jerseys start at $28, pants are $40 and hats start at $30.{" "}
              <Link href="/contact" className={css.textLink}>Contact us for a team quote</Link>{" "}
              with the styles and quantities you need.
            </p>
          </section>

          <section className={css.block} id="softball-bundles">
            <div className="flex items-center gap-5">
              <Image className="hidden sm:block rounded-md" src="/sports/generated/softball-sa-catalog.png" alt="Custom softball uniform design with coordinating pants and visor" width={98} height={98} />
              <div>
                <h2 className={css.sectionTitle}>2026 Softball Bundles</h2>
                <p className={css.deck}>These per-player prices apply to softball teams only. We design your softball apparel in your team colors.</p>
              </div>
            </div>
            <div className={css.bundles}>
              {BUNDLES.map((b) => (
                <article key={b.name}>
                  <h3 className={css.minor}>{b.name}</h3>
                  <p className="mt-4 text-sm">From <strong className="text-2xl text-black">{formatDollars(b.priceCents)}</strong>{" "}
                    <s>{formatDollars(b.compareAtCents)}</s>
                  </p>
                  <p className="mt-2 text-sm">{b.blurb}</p>
                  <ul className="mt-4 space-y-1 text-sm">
                    {b.includes.map((i) => <li key={i}>✓ {i}</li>)}
                  </ul>
                  <strong>Save {formatDollars(b.compareAtCents - b.priceCents)} per player</strong>
                </article>
              ))}
            </div>
            <p className="mt-5 text-sm">{BUNDLE_UPGRADE_NOTE}</p>
            <p className="mt-2 text-sm">Product photography is a design example. Every team receives its own colors, logos, names, and numbers.</p>
          </section>

          <div className={`${css.block} ${css.prices}`}>
            <PriceTable {...jerseys} />
            <div>{otherGroups.map(group => <PriceTable key={group.group} {...group} />)}</div>
          </div>
        </div>
      </div>

      <section className={`${css.wrap} ${css.block} ${css.footnote}`}>
        <div>
          <h2 className={css.sectionTitle}>The fine print</h2>
          <p className="mt-4 text-sm text-muted">
            Prices shown are our 2026 rates. We review pricing as material costs, shipping rates and duties change.
            Tax, shipping and any disclosed specialty fee are separate. Your invoice shows the final amount for approval.
          </p>
          <div className={css.actions}>
            <Link href="/design" className={css.gold}>Start a custom design</Link>
            <Link href="/team-order" className={css.outline}>Start a team order</Link>
          </div>
        </div>
        <ul className="text-sm">
          <li>Prices are per piece, plus tax. Fully custom design in your colors is included.</li>
          <li>Shipping is calculated by weight at checkout. Local pickup in Ocala is always free.</li>
          <li>{STANDARD_PRODUCTION_COPY}</li>
          <li>{RUSH_PRODUCTION_COPY} {PRIORITY_PRODUCTION_COPY}</li>
          <li>{SHIPPING_TIMING_COPY}</li>
          <li>Contact us for a custom quote on hype chains or anything you don&apos;t see here.</li>
        </ul>
      </section>
    </div>
  );
}
