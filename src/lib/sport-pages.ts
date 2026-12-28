// Sport-specific uniform landing pages (multi-sport expansion). Shared data
// consumed by the /custom-<sport>-uniforms pages.

import type { Metadata } from "next";
import { flagFootballPhotos, volleyballPhotos, type GalleryPhoto } from "@/lib/gallery";
import { BADMINTON_PAGE } from "@/lib/badminton-page";
import { RECREATION_SPORT_PAGES } from "@/lib/recreation-sport-pages";
import { BUNDLES, formatDollars, PRACTICE_JERSEY_CENTS, PRACTICE_JERSEY_PRICE } from "@/lib/pricing";
import { itemPriceCents, jerseyPriceCents } from "@/lib/team-order-pricing";
import { minPiecesForItems } from "@/lib/order-items";
import { STANDARD_PRODUCTION_COPY } from "@/lib/customer-policy";

const hats = itemPriceCents("snapback_hat");
const pants = itemPriceCents("long_pants");
const fullButton = jerseyPriceCents("full");
const flagTop = itemPriceCents("flag_football_jersey");
const flagShorts = itemPriceCents("shorts", null, false, null, ["flag_football_jersey"]);
export const baseballUniformCents = fullButton + pants + hats;
export const flagUniformCents = flagTop + flagShorts;
const crew = jerseyPriceCents("crew");
const camp = jerseyPriceCents("bowling");
const cheerMinimum = minPiecesForItems(["cheer_uniform"]);
const gameDay = formatDollars(BUNDLES[0].priceCents);

export type SportPage = {
  slug: string; // URL path segment, e.g. "custom-basketball-uniforms"
  sport: string;
  h1: string;
  metaTitle: string;
  metaDescription: string;
  intro: string;
  mockup: string; // Slugger-branded mockup image
  mockupAlt?: string;
  mockupDimensions?: { width: number; height: number };
  conceptOnly?: boolean;
  heroCaption?: string;
  teamFeature?: { name: string; hero: GalleryPhoto; details: GalleryPhoto[] };
  buyingGuide?: { title: string; body: string }[];
  offerings: { t: string; d: string }[];
  localBody: string;
  /** 2 sport-specific paragraphs of real content. */
  deepDive: string[];
  /** Sport-specific FAQs (rendered + FAQPage JSON-LD). */
  faqs: { q: string; a: string }[];
  /** Real product photos of gear we actually made (shown before gallery). */
  realPhotos?: { src: string; alt: string }[];
  /** Sport-specific rows for the pricing strip (from the 2026 price sheet). */
  pricing?: { label: string; cents: number }[];
  /** Override the pricing footnote (defaults to the jersey line with hats). */
  priceNote?: string;
};

export const SPORT_PAGES: SportPage[] = [
  {
    slug: "custom-cheer-uniforms",
    sport: "Cheer",
    h1: "Custom Cheer Uniforms",
    realPhotos: [
      { src: "/products/cheer/azalea-rhinestone-cheer.png", alt: "Custom rhinestone cheer uniform - black and gold Azalea Bulldogs long-sleeve shell and pleated skirt - Slugger Athletics" },
      { src: "/products/cheer/bulls-rhinestone-cheer.png", alt: "Custom rhinestone cheer uniform - black and red Bulls crop top and pleated skirt with crystals - Slugger Athletics" },
    ],
    // Cheer has no hats, and cheer sizing runs youth-to-adult (not to 5XL).
    priceNote: `Top and bottom sized separately · design included · ${cheerMinimum} sets minimum per design`,
    metaTitle: "Custom Cheer Uniforms & Rhinestone Sets - Free Design | Slugger Athletics",
    metaDescription:
      "Custom sublimated cheer uniforms and full sets - crop-top and skirt sets, briefs, pom-poms, bows, socks, and bags - with your colors, mascot graphics, and optional rhinestone detailing. Free design, from $120, designed in Ocala, FL.",
    intro:
      "Custom sublimated cheer uniforms and full sets, designed free in your colors with custom mascot graphics and optional applied rhinestones. Crop-top and skirt sets, briefs, pom-poms, bows, socks, and bags, designed in Ocala, FL and shipped nationwide.",
    mockup: "/styles/sport-cheer.jpg",
    offerings: [
      { t: "Cheer Uniforms", d: "Sublimated crop-top and skirt sets in your colors, simple or finished with applied rhinestones. Tops and bottoms are sized separately." },
      { t: "Briefs & Crop Tops", d: "Matching briefs and crop tops to round out the look for practice and competition." },
      { t: "Pom-Poms, Bows & Bags", d: "Coordinated pom-poms, hair bows, and team bags so the whole squad matches head to toe." },
      { t: "Custom Socks", d: "Team socks sublimated to match your uniform design." },
    ],
    localBody:
      "From all-star gyms to school and rec squads across Ocala and Central Florida, we design cheer sets free, produce them in full-dye sublimation, and deliver locally or ship anywhere. One roster link sizes the whole squad, and every family can order their own through a free team store.",
    deepDive: [
      "Cheer uniforms take a beating - tumbling, stunting, and a full season of competitions - so we dye your colors, patterns, and mascot graphics directly into the fabric. The sublimated artwork will not crack or peel. For extra competition sparkle, genuine applied rhinestones are available as a separate finish.",
      "Everything coordinates: crop-top and skirt sets, briefs, matching pom-poms, hair bows, socks, and team bags, all in one design. Send us your gym's colors and logo, or just an idea, and our in-house designer sends a free mockup before you spend a dollar. Once you approve it, one shared roster link sizes the whole squad and each family can order their own pieces through a free team store.",
    ],
    faqs: [
      { q: "How much do custom cheer uniforms cost?", a: "Simple sublimated uniform sets start at $120, and rhinestone sets are $175. Accessories: socks $20, hair bows $25, pom-poms $40, briefs $35, crop tops $48, and team bags $90. Full-package pricing is available when you outfit the whole squad." },
      { q: "Can you match our gym's colors and add rhinestones?", a: "Yes. You pick your exact colors, and rhinestones, metallic accents, and your mascot are all part of the design. There are no per-color charges." },
      { q: "Do you outfit all-star gyms and school squads?", a: "Both, plus rec and youth teams. Every squad uses the same free-design, roster-based process, with a team store so each family orders their own set." },
      { q: "How long does a cheer order take?", a: "Standard production is three weeks after final design approval, final roster submission, and deposit payment. A confirmed rush ($100 for 1–49 pieces; $150 for 50+ pieces) targets two weeks; shipping time is additional." }, { q: "Do you make youth cheer uniforms, and what is the minimum order?", a: `Yes. The minimum is ${cheerMinimum} cheer sets per design. You can select the top and skirt sizes separately. Request a free design proof and confirm the size chart for your chosen style before you submit the roster.` },
    ],
    pricing: [
      { label: "Top + Skirt Set", cents: 12000 },
      { label: "Rhinestone Top + Skirt", cents: 17500 },
      { label: "Crop Top", cents: 4800 },
      { label: "Brief Short", cents: 3500 },
      { label: "Pom-Poms", cents: 4000 },
      { label: "Hair Bow", cents: 2500 },
      { label: "Team Bag", cents: 9000 },
      { label: "Socks", cents: 2000 },
    ],
  },
  {
    slug: "custom-baseball-uniforms",
    sport: "Baseball",
    h1: "Custom Baseball Uniforms",
    metaTitle: "Custom Baseball Uniforms & Jerseys - From $28, Free Design",
    metaDescription:
      `Custom baseball jerseys from ${formatDollars(crew)} with names and numbers. A full-button jersey, pants and hat start at ${formatDollars(baseballUniformCents)} per player. Get a free team design.`,
    intro:
      "Custom sublimated baseball jerseys cost $28 for crew neck, $32 for two-button and $35 for full-button. Names, numbers and unlimited colors are included. Travel ball, rec league, high school and adult teams can review a free design before ordering.",
    mockup: "/styles/baseball-swamp-donkeys.jpg",
    offerings: [
      { t: "Every Jersey Style", d: "Crew neck, two-button, full-button, and quarter-zip - all fully custom sublimated with your design baked into the fabric." },
      { t: "Travel Ball Ready", d: "Choose a home jersey, an away jersey or both. Each item is priced separately. Parents can enter sizes on a shared roster." },
      { t: "Pants, Hats & Socks", d: "Complete the kit: baseball pants, in-house embroidered caps, and custom socks that match your design." },
      { t: "Print-File Verified", d: "Every roster is AI-checked against the print file before production - names and numbers come out right." },
    ],
    localBody:
      "We outfit baseball teams across Ocala, Marion County, and Central Florida - and ship nationwide. Local travel ball clubs get free design proofs, a team store for parent orders, and pickup at our Ocala shop.",
    deepDive: ["Baseball is where Slugger started, and it is still most of what leaves our shop. We build full-dye sublimated jerseys - the same construction the big travel programs wear - where your colors, logos, pinstripes, and numbers are dyed into the polyester instead of pressed on top. That means a 10U team's jerseys look as sharp in the last tournament of the season as the first, with no cracked numbers and no peeling logos.", "Every order starts with a free mockup from our in-house designer: send your logo and colors (or just an idea) and you will see your exact uniform before spending a dollar on production. Once you approve, your coaches and parents use a shared roster link so every player's name, number, and size lands correctly - and our AI print-file check verifies every piece against the roster before production starts."],
    faqs: [
      { q: "What would ten two-button baseball jerseys cost?", a: `Ten two-button baseball jerseys at ${formatDollars(jerseyPriceCents("two"))} each cost ${formatDollars(10 * jerseyPriceCents("two"))} before tax and shipping. The price includes the design, individual names and numbers. Tell us if you also need pants or caps.` },
      {"q": "How much do custom baseball uniforms cost?", "a": "Jerseys run $28 (crew), $30 (V-neck), $32 (two-button), $35 (full-button), and $40 (quarter-zip) with the design included. Pants are $40 and hats start at $30. Tax and shipping are separate."}, {"q": "How long does a baseball uniform order take?", "a": "Standard production is 3 weeks after the final proof, final roster, and deposit are complete. Confirmed 2-week Rush production is $100 for 1–49 pieces or $150 for 50+ pieces. Shipping time is additional."}, { q: "Can we order home and away baseball jerseys for travel ball?", a: "Yes. We price each jersey, pair of pants and hat separately. Text (352) 414-7270 with your styles and quantities for a custom team quote. Families can order individually through a free team store." }, {"q": "Do you make youth baseball uniforms, and what is the minimum order?", "a": "Yes - youth baseball uniforms and jerseys come in every size from Youth Small up at the same flat price as adult, with names and numbers included. The minimum is 6 pieces per design, and the design mockup is free. Standard production is 3 weeks after the final proof, roster, and deposit; shipping time is additional."}],
    pricing: [{ label: "Jerseys from", cents: crew }, { label: "Full-button jerseys", cents: fullButton }, { label: "Custom pants", cents: pants }, { label: "Hats from", cents: hats }],
  },
  {
    slug: "custom-softball-uniforms",
    sport: "Softball",
    h1: "Custom Softball Uniforms",
    metaTitle: "Custom Softball Uniforms & Jerseys - Racerbacks, Free Design",
    metaDescription:
      "Custom sublimated softball uniforms - racerback and short-sleeve jerseys with names and numbers included, from $28. Free design mockup, fast turnaround, designed in Ocala, FL.",
    intro:
      "Custom sublimated softball jerseys - racerback, sleeveless, or short-sleeve - designed free and produced with your whole roster's names, numbers, and sizes. Fastpitch, slowpitch, church league, or The Villages rec ball: one roster link outfits the team.",
    mockup: "/media/DSCF3242-scaled.jpg",
    offerings: [
      { t: "Racerbacks & Sleeves", d: "Women's racerback, sleeveless, and short-sleeve cuts in the same custom design - every player picks their fit." },
      { t: "Matching Everything", d: "Pants, shorts, visors, snapbacks, and custom socks to complete the look." },
      { t: "Team Bundles", d: `The Game Day bundle includes a crew jersey, pants and a snapback hat for ${gameDay} per player.` },
      { t: "Free Design, Real Proof", d: "See your exact design on a mockup before a single piece is produced - revisions included." },
    ],
    localBody:
      "From Ocala fastpitch to The Villages' massive rec softball scene, we outfit Central Florida softball teams with free design work and local pickup - and ship anywhere in the US.",
    deepDive: ["Softball uniforms have their own rules: racerbacks and sleeveless cuts have to fit right, colors run brighter, and half the roster wants a different cut than the other half. Our sublimated softball jerseys handle all of it - every player picks her own cut and size through the roster link while the design stays identical across the team.", "From Ocala fastpitch to The Villages' senior leagues, we outfit programs with a free design mockup first, revisions included, and production only after you approve. Names, numbers, and unlimited colors are part of the price - no per-color charges, ever."],
    faqs: [
      { q: "How much would 12 full-button softball jerseys cost?", a: `Twelve standard full-button softball jerseys at ${formatDollars(jerseyPriceCents("full"))} each come to ${formatDollars(12 * jerseyPriceCents("full"))} before tax and shipping. Your team artwork, player names and numbers are included. Pants and hats are separate.` },
      { q: "Does every jersey get the name and number shown on the proof?", a: "The proof shows how the lettering will look and where it goes. The roster supplies each player’s own name, number and size. Tell us which coaches need a different label or a blank back, then check those details before payment." },
      {"q": "How much do custom softball uniforms cost?", "a": "Sublimated jerseys start at $28 with the design, names, and numbers included. Racerback and sleeveless cuts price the same as short-sleeve - no upcharges by cut or size."}, {"q": "Can players choose different cuts in the same design?", "a": "Yes - racerback, sleeveless, or short-sleeve per player. Everyone picks their own cut and size through your team's roster link, and the design stays consistent."}, {"q": "Do you make matching visors and hats?", "a": "Yes - embroidered visors, snapbacks, and fitted caps are made in-house in Ocala with a 6-hat minimum per design, often ready in days."}, {"q": "Do you make youth softball uniforms, and what is the minimum order?", "a": "Yes - youth softball uniforms come in every size from Youth Small up at the same flat price as adult, with names and numbers included. The minimum is 6 pieces per design, the design mockup is free (design your own in minutes with our AI jersey maker), and standard production is 3 weeks after the final proof, final roster, and deposit; confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces, and shipping time is additional."}],
    pricing: [{ label: "Jerseys from", cents: 2800 }, { label: "Practice jerseys", cents: PRACTICE_JERSEY_CENTS }, { label: "Hats from", cents: hats }, { label: "Bundles from", cents: BUNDLES[0].priceCents }],
  },
  {
    slug: "custom-basketball-uniforms",
    sport: "Basketball",
    h1: "Custom Basketball Uniforms",
    metaTitle: "Custom Basketball Uniforms & Jerseys - Reversibles $85",
    metaDescription:
      "Custom sublimated basketball uniforms and reversible jerseys ($85 for two looks in one) with names and numbers included. Free design, designed in Ocala, FL, shipped nationwide.",
    intro:
      "Custom sublimated basketball jerseys and shorts - including reversible uniforms at $85 that give your squad home and away looks in a single piece. AAU, church league, school, or rec: free design mockup first, then production.",
    mockup: "/styles/basketball-nightmare.jpg",
    offerings: [
      { t: "Reversible Uniforms", d: "Two looks in one - our $85 reversible is the AAU favorite: flip it and you're in away colors." },
      { t: "Jersey + Shorts Sets", d: "Fully sublimated tops and matching shorts with your logos and player numbers." },
      { t: "Warmups & Shooters", d: `Hoodies, practice jerseys (${PRACTICE_JERSEY_PRICE}), and shooting shirts that match your set.` },
      { t: "Per-Player Roster Entry", d: "Share one link - every player enters their own name, number, and sizes." },
    ],
    localBody:
      "Ocala and Central Florida basketball programs get free design proofs, honest per-piece pricing, and local pickup - AAU clubs nationwide get the same design work with shipping to your gym.",
    deepDive: ["Basketball programs love one thing above all: the reversible. Ours is $85 for a fully sublimated uniform with home colors on one side and away on the other - one purchase, two looks, no second order halfway through the season. AAU clubs run them all year.", `Standard jersey-and-shorts sets are fully custom too, from youth rec leagues to men's league teams that want to look like they mean it. Free design mockup first, per-player sizing through the roster link, and matching practice jerseys at ${PRACTICE_JERSEY_PRICE} for scrimmage nights.`],
    faqs: [{"q": "How much are custom basketball uniforms?", "a": `Reversible uniforms are $85 (two looks in one). Standard sublimated jerseys start at $28, with matching shorts and ${PRACTICE_JERSEY_PRICE} practice jerseys available in the same design.`}, {"q": "Do you outfit AAU teams outside Florida?", "a": "Yes - design and approval happen online, and we ship nationwide. Central Florida teams can pick up at our Ocala shop."}, {"q": "Can we get names and numbers on both sides of a reversible?", "a": "Numbers yes - both sides are fully sublimated, so numbers on each side are included in the price. We will lay it out in your free mockup."}, {"q": "Do you make youth basketball uniforms, and what is the minimum order?", "a": "Yes - youth basketball uniforms come in every size from Youth Small up at the same flat price as adult, with names and numbers included. The minimum is 6 pieces per design, the design mockup is free (design your own in minutes with our AI jersey maker), and standard production is 3 weeks after the final proof, final roster, and deposit; confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces, and shipping time is additional."}],
    realPhotos: [{ src: "/styles/basketball-reversible.jpg", alt: "Reversible custom basketball jersey - black side and royal blue MAVS side, made by Slugger Athletics" }, { src: "/styles/basketball-pink-sets.jpg", alt: "Custom sublimated basketball uniforms - pink and white and pink and purple claw-design jersey and shorts sets by Slugger Athletics" }, { src: "/styles/basketball-eagles-nightmare.jpg", alt: "Custom basketball uniforms - white and navy Eagles set and purple Nightmare jersey and shorts by Slugger Athletics" }, { src: "/styles/basketball-invention.jpg", alt: "Custom basketball uniform - black and orange hex-pattern corporate team jersey and shorts by Slugger Athletics" }],
    pricing: [{ label: "Reversible uniform", cents: 8500 }, { label: "Jerseys from", cents: 2800 }, { label: "Custom shorts", cents: 2500 }, { label: "Practice jerseys", cents: PRACTICE_JERSEY_CENTS }],
  },
  {
    slug: "custom-soccer-uniforms",
    sport: "Soccer",
    h1: "Custom Soccer Uniforms",
    metaTitle: "Custom Soccer Uniforms & Kits - Jerseys from $28, Free Design",
    metaDescription:
      "Custom sublimated soccer jerseys and full kits from $28 - names, numbers, and club crests included. Free design mockup, designed in Ocala, FL, shipped nationwide.",
    intro:
      "Custom sublimated soccer kits - jerseys from $28 with your crest, sponsor logos, names, and numbers dyed into the fabric so they never peel or crack. Club, school, adult league, or co-ed rec: free design first, production after approval.",
    mockup: "/styles/soccer-kit-tile.jpg",
    offerings: [
      { t: "Full Kits", d: "Jerseys, shorts, and custom socks in one matching design - per-player bundle pricing available." },
      { t: "Crests & Sponsors", d: "Unlimited colors and logos included - sponsor patches cost nothing extra with sublimation." },
      { t: "Keeper Kits", d: "Distinct goalkeeper colors in the same design language, sized per player." },
      { t: "Youth Through Adult", d: "Youth Small to 5X-Large at the same flat price - no size upcharges." },
    ],
    localBody:
      "We outfit soccer clubs across Marion County and Central Florida with free design work, per-player roster entry, and local pickup - and ship kits to clubs nationwide.",
    deepDive: ["Soccer kits live and die on the details: the crest has to be crisp, the sponsor logos have to be right, and the keeper needs to stand out without looking like a different team. Because our kits are fully sublimated, crests, sponsors, and pattern work cost nothing extra - the whole design is dyed into the fabric in one pass.", "We build kits for clubs, schools, and adult leagues: jerseys from $28, shorts and custom socks to match, and keeper kits in contrast colors within the same design language. Free mockup first, sizes youth through 5X at one price."],
    faqs: [{"q": "How much does a custom soccer kit cost?", "a": "Jerseys start at $28 with crests, sponsors, names, and numbers included. Add shorts ($25) and custom socks ($15) for a full kit - bundle pricing available per player."}, {"q": "Are sponsor logos extra?", "a": "No - sublimation prints the whole design at once, so sponsor logos, crests, and patterns are included no matter how many you add."}, {"q": "Can you do goalkeeper kits?", "a": "Yes - keeper kits come in contrast colors within your team's design so the ref is happy and the kit still looks like yours."}, {"q": "Do you make youth soccer kits, and what is the minimum order?", "a": "Yes - youth soccer kits come in every size from Youth Small up at the same flat price as adult, with names and numbers included. The minimum is 6 pieces per design, the design mockup is free (design your own in minutes with our AI jersey maker), and standard production is 3 weeks after the final proof, final roster, and deposit; confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces, and shipping time is additional."}],
    realPhotos: [{ src: "/styles/soccer-kit-black.jpg", alt: "Custom sublimated soccer kit - black and white striped jersey and shorts made by Slugger Athletics" }, { src: "/styles/soccer-kit-blue.jpg", alt: "Custom sublimated soccer kit - royal blue and white youth jersey and shorts made by Slugger Athletics" }],
    pricing: [{ label: "Jerseys from", cents: 2800 }, { label: "Custom shorts", cents: 2500 }, { label: "Custom socks", cents: 1500 }, { label: "Practice jerseys", cents: PRACTICE_JERSEY_CENTS }],
  },
  {
    slug: "custom-flag-football-uniforms",
    sport: "Flag Football",
    h1: "Custom Flag Football Uniforms & Jerseys",
    metaTitle: "Custom Flag Football Uniforms - Spandex, From $28 | Names & Numbers Included",
    metaDescription:
      `Custom flag football jerseys for ${formatDollars(flagTop)} or ${formatDollars(flagUniformCents)} with matching shorts. Youth and adult sizes include names, numbers and a free design proof.`,
    intro:
      `A custom sleeveless flag football jersey costs ${formatDollars(flagTop)}. Add matching shorts for a ${formatDollars(flagUniformCents)} uniform. The lightweight stretch spandex moves with you on quick cuts. Youth and adult sizes cost the same, with team colors, names and numbers included. Review a free mockup before you order.`,
    mockup: "/styles/sport-flag-football.jpg",
    heroCaption: "The Coginchaug Devils wear short-sleeve jerseys for youth flag football.",
    teamFeature: {
      name: "Coginchaug Devils",
      hero: flagFootballPhotos.huddle,
      details: [flagFootballPhotos.team, flagFootballPhotos.sideline],
    },
    offerings: [
      { t: "Youth & Adult Leagues", d: "Same flat price from Youth Small to 5X-Large - outfit the whole league bracket." },
      { t: "Stretch Spandex Fit", d: "Lightweight four-way stretch spandex built for flag pulls, quick cuts, and Florida heat." },
      { t: "Shirt, Shorts, or Full Uniform", d: "Game shirt $28, shorts $28, or the full uniform for $56 - names and numbers included." },
      { t: "Clear Production Timing", d: "Standard production is 3 weeks after the final proof, final roster, and deposit. Confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces; shipping time is additional." },
    ],
    localBody:
      "From Ocala youth leagues to adult flag nights, we keep Central Florida flag teams looking sharp - free designs, per-player sizing, and pickup at the shop.",
    deepDive: ["Flag football is the fastest-growing team sport in Florida - youth leagues, adult co-ed nights, and now girls' high school flag. Our flag football uniforms are cut from lightweight stretch spandex made for flag pulls and July humidity, with names, numbers, and team colors printed in so they survive a whole season. A custom game shirt is $28, matching shorts are $28, and the full shirt-and-shorts uniform is $56.", "Leagues love ordering with us because every team can run its own colorway inside one design family, and each roster fills itself through a shared link - no size spreadsheets, no collecting cash."],
    faqs: [{"q": "How much is a custom flag football uniform?", "a": "A custom flag football game shirt is $28 and matching shorts are $28, so the full uniform (shirt plus shorts) is $56. Names, numbers, and team colors are included, at one flat price from youth to adult sizes."}, {"q": "What material are your flag football uniforms made of?", "a": "Lightweight four-way stretch spandex, built for flag pulls, quick cuts, and Florida heat. Names and numbers are printed in so they will not peel or crack over a season."}, {"q": "Do you make youth flag football uniforms?", "a": "Yes. Youth flag football uniforms come in every size from Youth Small up at the same flat price as adult, with names and numbers included - great for rec leagues and NFL Flag-style programs."}, {"q": "Can you outfit an entire flag football league?", "a": "Yes. We run one design family with a different colorway per team, and each team gets its own roster link so players enter their own name, number, and size. Ask about league pricing on the total piece count."}, {"q": "How fast can a flag football order turn around?", "a": "Standard production is 3 weeks after the final proof, final roster, and deposit. Confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces; shipping time is additional. Short season? Start the free design now and lock sizes later."}],
    realPhotos: [
      { src: "/styles/flag-football-1.jpg", alt: "Custom purple and black flag football uniform with flag belt - sleeveless jersey and shorts, front and back, by Slugger Athletics" },
      { src: "/styles/flag-football-2.jpg", alt: "Custom blue lightning flag football uniform with flag belt - jersey and shorts by Slugger Athletics" },
      { src: "/styles/flag-football-3.jpg", alt: "Custom green and black flag football uniform with flag belt - jersey and shorts by Slugger Athletics" },
      { src: "/styles/flag-football-4.jpg", alt: "Custom gold flag football uniform with flag belt - jersey and shorts by Slugger Athletics" },
      { src: "/styles/flag-football-5.jpg", alt: "Custom red flame flag football uniform with flag belt - jersey and shorts by Slugger Athletics" },
      { src: "/styles/flag-football-6.jpg", alt: "Custom teal flag football uniform with flag belt - jersey and shorts by Slugger Athletics" },
    ],
    pricing: [{ label: "Game shirt", cents: flagTop }, { label: "Shorts", cents: flagShorts }, { label: "Full uniform (shirt + shorts)", cents: flagUniformCents }, { label: "Hats from", cents: hats }],
  },
  {
    slug: "custom-football-uniforms",
    sport: "Football",
    h1: "Custom Football Uniforms & Jerseys",
    metaTitle: "Custom Football Jerseys & Uniforms - From $35, Free Design",
    metaDescription:
      "Custom sublimated football jerseys with names and numbers included: $35 regular fit, or $45 pad-cut to wear over shoulder pads. Youth football jerseys, 7v7, and adult leagues - free design mockup, designed in Ocala, FL.",
    intro:
      "Custom sublimated football jerseys built for Friday nights and Saturday mornings - names, numbers, and team colors dyed into breathable performance fabric. A game jersey is $35 in a regular fit, or $45 pad-cut to wear over shoulder pads. Youth tackle, 7v7, or adult league: free design mockup first, production after you approve.",
    mockup: "/styles/football-game-jersey.jpg",
    offerings: [
      { t: "Game & Practice Jerseys", d: `Sublimated game jerseys plus ${PRACTICE_JERSEY_PRICE} dry-fit practice shirts in the same design language.` },
      { t: "7v7 & Tournament Sets", d: "Lightweight kits built for passing leagues and tournament weekends." },
      { t: "Sideline Gear", d: "Hoodies, quarter-zips, and embroidered caps for coaches and the sideline crew." },
      { t: "Youth Through Adult", d: "Youth Small to 5X-Large at the same flat price - no size upcharges." },
    ],
    localBody:
      "From Marion County youth football to adult leagues across Central Florida, we outfit programs with free design work and local pickup - and ship nationwide.",
    deepDive: ["From youth tackle programs to 7v7 circuits, football uniforms take the most abuse of any sport we make - which is exactly why sublimation matters. Numbers and logos dyed into the fabric cannot crack in a pile-up or peel in the wash, and the breathable poly holds up under pads.", `We outfit full programs: game jerseys, ${PRACTICE_JERSEY_PRICE} dry-fit practice shirts in team colors, and sideline gear - hoodies, quarter-zips, and embroidered caps for coaches and staff, all in one design language.`],
    faqs: [{"q": "How much are custom football jerseys?", "a": `A custom sublimated football game jersey is $35 in a regular fit, or $45 pad-cut to wear over shoulder pads, with names and numbers included. Practice-weight dry-fit shirts are ${PRACTICE_JERSEY_PRICE}, sideline hoodies $40, and embroidered caps from ${formatDollars(hats)}.`}, {"q": "Do the jerseys work with shoulder pads?", "a": "Yes. Order the pad-cut jersey at $45 and it is built roomier to fit over shoulder pads; the $35 regular fit is for 7v7, flag, or no-pad wear. Tell us the age group and we will confirm sizing in your free mockup review."}, {"q": "Can you outfit coaches and staff to match?", "a": "Absolutely - matching polos, quarter-zips, hoodies, and caps in the same design family, added to the same team order."}, {"q": "Do you make youth football jerseys and uniforms?", "a": "Yes - youth football jerseys from Youth Small up, at $35 regular fit or $45 pad-cut for over shoulder pads, all at one flat price. Tackle, flag, or 7v7."}],
    realPhotos: [{ src: "/styles/football-game-jersey.jpg", alt: "Custom sublimated tackle football game jersey - red Georgia design with over-pads cut and mesh panels, made by Slugger Athletics" }, { src: "/styles/football-palms.jpg", alt: "Custom youth football game jersey - black with blue and purple palm tree sublimation, Slugger Athletics house design" }],
    pricing: [{ label: "Jersey (regular fit)", cents: 3500 }, { label: "Jersey (over pads)", cents: 4500 }, { label: "Practice jerseys", cents: PRACTICE_JERSEY_CENTS }, { label: "Sideline hoodies", cents: 4000 }, { label: "Hats from", cents: hats }],
  },
  {
    slug: "custom-pickleball-shirts",
    sport: "Pickleball",
    h1: "Custom Pickleball Shirts",
    metaTitle: "Custom Pickleball Shirts & Team Jerseys - Free Design",
    metaDescription:
      `Custom pickleball shirts and club jerseys - dry-fit performance fabric with your club name and colors, from ${PRACTICE_JERSEY_PRICE}. Free design, designed in Ocala, FL near The Villages.`,
    intro:
      `Pickleball clubs deserve better than plain tees. Custom dry-fit pickleball shirts from ${PRACTICE_JERSEY_PRICE} - your club name, colors, and sponsors sublimated into breathable performance fabric that handles Florida heat. Free design mockup before anything is produced.`,
    mockup: "/styles/dink-tank-pickleball.png",
    realPhotos: [
      { src: "/styles/dink-tank-pickleball.png", alt: "Custom pickleball jersey - The Dink Tank black, purple, and green sublimated jersey, front and back - Slugger Athletics" },
      { src: "/styles/dink-tank-pickleball-purple.png", alt: "Custom pickleball jersey - The Dink Tank purple and yellow sublimated jersey, front and back - Slugger Athletics" },
    ],
    offerings: [
      { t: `Club Shirts from ${PRACTICE_JERSEY_PRICE}`, d: "Dry-fit practice-weight shirts for the whole club, or premium jersey builds from $28." },
      { t: "Ladder & League Sets", d: "Distinct colorways per team within one club design - great for intramural ladders." },
      { t: "The Villages Ready", d: "We are minutes from the biggest pickleball scene in America - local pickup or delivery." },
      { t: "Hats & Visors", d: "In-house embroidered caps and visors that match the shirts - 6 per design gets you started." },
    ],
    localBody:
      "Between Ocala, Top of the World, and The Villages, Central Florida is pickleball country - and we are its local custom shirt shop. Club orders get free design and quick local turnaround.",
    deepDive: [`Central Florida is the pickleball capital of America, and club shirts are how you tell your ladder from the visitors. Our ${PRACTICE_JERSEY_PRICE} dry-fit shirts carry your club name, colors, and sponsors in full sublimation - breathable enough for an August round-robin, sharp enough for tournament photos.`, "Clubs order with one shared link: every member picks their own size (and name on the back if you want), pays for their own shirt through your free club store, and we produce the whole batch in one run. No treasurer required."],
    faqs: [{"q": "How much are custom pickleball shirts?", "a": `Quality dry-fit club shirts are ${PRACTICE_JERSEY_PRICE} each with your design included. Premium jersey builds start at $28, and matching embroidered visors and hats start at 6 per design.`}, {"q": "Can members buy their own shirts?", "a": "Yes - we set up a free online club store where every member orders and pays for their own shirt and size. The club never collects money."}, {"q": "Do you serve The Villages?", "a": "We are about 40 minutes north in Ocala - delivery to The Villages or pickup at the shop, whichever your club prefers."}, {"q": "What is the minimum order, and is the design free?", "a": "The minimum is 6 pieces per design, and the design mockup is free - design your own in minutes with our AI maker. Sizes run youth through adult at one flat price, names included, and standard production is 3 weeks after the final proof, final roster, and deposit; confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces, and shipping time is additional."}],
    pricing: [{ label: "Dry-fit club shirts", cents: PRACTICE_JERSEY_CENTS }, { label: "Premium jerseys from", cents: 2800 }, { label: "Hats from", cents: hats }, { label: "Quarter-zips", cents: 4000 }],
  },
  {
    slug: "custom-volleyball-uniforms",
    sport: "Volleyball",
    h1: "Custom Volleyball Uniforms",
    metaTitle: "Custom Volleyball Uniforms & Jerseys - Free Design",
    metaDescription:
      "Custom sublimated volleyball jerseys and uniforms with names and numbers included, from $28. Club, school, and beach teams - free design, designed in Ocala, FL.",
    intro:
      "Custom sublimated volleyball jerseys - indoor, beach, or club - with numbers, names, and libero sets handled correctly. From $28 per jersey with the design included, sized youth through adult at one flat price.",
    mockup: "/styles/sport-volleyball.jpg",
    teamFeature: {
      name: "Kettering Bulldogs",
      hero: volleyballPhotos.action,
      details: [volleyballPhotos.team, volleyballPhotos.huddle],
    },
    offerings: [
      { t: "Indoor & Beach Kits", d: "Jerseys, shorts, and tanks in matching designs - libero contrast sets included." },
      { t: "Club Season Packages", d: "Home & away bundle pricing per player for club season schedules." },
      { t: "Practice Gear", d: `${PRACTICE_JERSEY_PRICE} dry-fit practice shirts in your club design for every gym session.` },
      { t: "Clear Production Timing", d: "Standard production is 3 weeks after the final proof, final roster, and deposit. Confirmed 2-week Rush is $100; shipping time is additional." },
    ],
    localBody:
      "We outfit school and club volleyball across Marion County and Central Florida with free designs and local pickup - and ship club kits nationwide.",
    deepDive: ["Volleyball kits need to move - and the libero needs contrast that officials accept. We build sublimated indoor and beach kits where every jersey, tank, and short comes from one design, with libero sets handled correctly from the first mockup.", `Club seasons are long: our bundles price a home-and-away set per player, and ${PRACTICE_JERSEY_PRICE} practice shirts in the same design keep every gym session on brand.`],
    faqs: [{"q": "How much do custom volleyball jerseys cost?", "a": `Sublimated jerseys start at $28 with numbers and names included; shorts and tanks match in the same design. Practice shirts are ${PRACTICE_JERSEY_PRICE}.`}, {"q": "Do you handle libero jerseys?", "a": "Yes - libero contrast sets come standard in our layouts so your kit passes officials' checks without looking like an afterthought."}, {"q": "Can each player pick her own size?", "a": "Yes - share one roster link and every player enters her own name, number, and sizes. No spreadsheets."}, {"q": "Do you make youth volleyball uniforms, and what is the minimum order?", "a": "Yes - youth volleyball uniforms come in every size from Youth Small up at the same flat price as adult, with names and numbers included. The minimum is 6 pieces per design, the design mockup is free (design your own in minutes with our AI jersey maker), and standard production is 3 weeks after the final proof, final roster, and deposit; confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces, and shipping time is additional."}],
    pricing: [{ label: "Jerseys from", cents: 2800 }, { label: "Custom shorts", cents: 2500 }, { label: "Practice jerseys", cents: PRACTICE_JERSEY_CENTS }, { label: "Quarter-zips", cents: 4000 }],
  },
  {
    slug: "custom-hockey-jerseys",
    sport: "Hockey",
    h1: "Custom Hockey Jerseys",
    metaTitle: "Custom Hockey Jerseys - Sublimated, Free Design",
    metaDescription:
      "Custom sublimated hockey jerseys with names and numbers included. Ice, roller, and ball hockey teams - free design mockup, designed in Ocala, FL.",
    intro:
      "Custom sublimated hockey jerseys for ice, roller, and ball hockey - full team designs with names, numbers, and shoulder yokes dyed in, never cracked or peeled. Free design mockup first; beer league logos welcome.",
    mockup: "/styles/sport-hockey.jpg",
    offerings: [
      { t: "Ice, Roller & Ball", d: "Loose athletic cuts sized for pads or none - your call per roster." },
      { t: "Home & Away Sets", d: "Two-jersey bundles per player so your squad matches on both ends of the schedule." },
      { t: "Beer League Friendly", d: "Bold logos, nicknames on the back, no judgment - 6-piece minimum per design." },
      { t: "Matching Extras", d: "Hoodies, practice shirts, and embroidered beanies-to-caps for the bench." },
    ],
    localBody:
      "Florida hockey is real - from Central Florida roller rinks to travel ice programs, we build custom jerseys with free design work, local pickup in Ocala, and nationwide shipping.",
    deepDive: ["Florida hockey is real - roller rinks, ball hockey leagues, and travel ice programs all over the state. We make loose-cut sublimated hockey jerseys with proper shoulder yokes and lace-collar looks, sized for pads or none, with every logo and number dyed in.", "Beer leagues get the same treatment as travel programs: bold logos, nicknames on the back if that is your thing, and a free mockup before anything is produced. 6-piece minimum per design."],
    faqs: [{"q": "How much are custom hockey jerseys?", "a": "Sublimated hockey jerseys are $55 each with names, numbers, and unlimited colors included in the design."}, {"q": "Are they cut for pads?", "a": "Your call per roster - we size loose for ice with pads or trimmer for roller and ball hockey. Mixed rosters are fine."}, {"q": "Can we put nicknames instead of last names?", "a": "Yes - whatever your league allows, we print. Each player enters their own name through the roster link."}, {"q": "Do you make youth hockey jerseys, and what is the minimum order?", "a": "Yes - youth hockey jerseys come in every size from Youth Small up at the same flat price as adult, with names or nicknames and numbers included. The minimum is 6 pieces per design, the design mockup is free (design your own in minutes with our AI jersey maker), and standard production is 3 weeks after the final proof, final roster, and deposit; confirmed 2-week Rush is $100 for 1–49 pieces or $150 for 50+ pieces, and shipping time is additional."}],
    pricing: [{ label: "Hockey jerseys", cents: 5500 }, { label: "Practice jerseys", cents: PRACTICE_JERSEY_CENTS }, { label: "Hoodies", cents: 4000 }, { label: "Hats from", cents: hats }],
  },
  {
    slug: "custom-bowling-shirts",
    sport: "Bowling",
    realPhotos: [
      { src: "/sports/bowling-misfits.png", alt: "Black Misfits bowling shirt with green and purple bowling ball and pin graphics." },
      { src: "/sports/bowling-gutter-balls-front.png", alt: "Three Gutter Balls bowlers wearing matching blue and black custom bowling shirts with personalized names on the front." },
      { src: "/sports/bowling-gutter-balls-back.png", alt: "Back view of the Gutter Balls team’s blue and black bowling shirts, featuring the team name, bowling balls, and pins." },
    ],
    h1: "Custom Bowling Shirts",
    metaTitle: "Custom Bowling Shirts | Crew & Full-Button Camp Collars",
    metaDescription: `Custom bowling shirts from Slugger Athletics. Crew jerseys ${formatDollars(crew)}, full-button camp collars ${formatDollars(camp)}. Six per design with names, sponsor logos and a free proof.`,
    intro: `Outfit your bowling league in a dry-fit crew jersey for ${formatDollars(crew)} or a full-button camp-collar shirt for ${formatDollars(camp)}. Order six or more in one design. Team artwork, individual names or nicknames and sublimated sponsor logos are included.`,
    mockup: "/styles/sport-bowling.jpg",
    offerings: [
      { t: "Full-button camp collar", d: "A fold-over collar, buttons all the way down and lightweight microfiber. Try contrasting side panels and a large team design on the back." },
      { t: "Crew-neck bowling jersey", d: "A collarless pullover for bowlers who prefer an athletic cut. Choose mesh or dry-fit fabric." },
      { t: "Names and sponsors", d: "Put a nickname on the chest, a sponsor on the sleeve and your team name across the back. Send us your league’s placement rules with the artwork." },
      { t: "More than one league team", d: "Send the shirt count for each color and design. We’ll confirm how the minimum applies to each group before you order." },
    ],
    localBody: "Slugger Athletics designs custom bowling shirts in Ocala, Florida. You can arrange local pickup or have us ship your team order anywhere in the US.",
    deepDive: [
      "Want a collar like a polo, with buttons all the way down? Ask for the full-button camp collar. A polo has a short row of buttons at the neck. For a shirt you pull on without any buttons, choose the crew neck.",
      "For your free proof, send a sketch, logo or screenshot. Tell us what you want on the front, back and sleeves. If your team is still picking a name, use a working name and flag it in the notes so you can confirm the spelling before approval.",
    ],
    faqs: [
      { q: "How much are custom bowling shirts for a team of six?", a: `Six crew-neck jerseys at ${formatDollars(crew)} each cost ${formatDollars(6 * crew)}. Six full-button camp-collar shirts at ${formatDollars(camp)} each cost ${formatDollars(6 * camp)}. Both totals are before tax and shipping and include a free design proof.` },
      { q: "Can six bowlers order different sizes and nicknames?", a: "Yes. The minimum is six shirts in the same design. Each bowler can have their own size, name or nickname and number. Check the size chart for your chosen cut and verify each roster entry before paying." },
      { q: "Can we put our sponsor’s logo on the sleeve?", a: "Yes. Sublimated sponsor logos are included. Send the clearest logo file you have, specify the left or right sleeve and check placement on the proof." },
      { q: "Does approving the bowling shirt proof start the three weeks?", a: `${STANDARD_PRODUCTION_COPY} Standard orders require a 50% deposit. Allow additional time for delivery. If you have a tournament coming up, send the date you need the shirts in hand so we can check the schedule.` },
      { q: "How can I check production and tracking?", a: "Use the email from your order to open the Slugger Order Portal. Check the order status and any available tracking there. If you need help, include your order reference when you contact us." },
    ],
    pricing: [{ label: "Crew-neck jersey", cents: crew }, { label: "Full-button camp collar", cents: camp }, { label: "Dry-fit practice shirt", cents: PRACTICE_JERSEY_CENTS }, { label: "Hats from", cents: hats }],
    priceNote: "Per shirt before tax and shipping · six per design · confirm size availability for your cut",
  },
  ...RECREATION_SPORT_PAGES,
  BADMINTON_PAGE,
];

/** Full page metadata for a sport landing page, including a sport-specific
 *  Open Graph / Twitter card image so a shared link shows that
 *  sport's uniform instead of a generic logo. */
export function sportMetadata(page: SportPage): Metadata {
  const url = `https://sluggerathletics.com/${page.slug}`;
  const hero = page.teamFeature?.hero;
  const image = hero
    ? { url: hero.file, alt: hero.alt }
    : { url: page.mockup, ...page.mockupDimensions, alt: page.mockupAlt ?? page.h1 };
  return {
    title: page.metaTitle.replace(/\s*\|\s*Slugger Athletics$/i, ""),
    description: page.metaDescription,
    alternates: { canonical: `/${page.slug}` },
    openGraph: {
      type: "website",
      siteName: "Slugger Athletics",
      title: page.metaTitle,
      description: page.metaDescription,
      url,
      images: [image],
    },
    twitter: { card: "summary_large_image", title: page.metaTitle, description: page.metaDescription, images: [image.url] },
  };
}
