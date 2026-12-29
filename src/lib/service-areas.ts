import type { LinkedFaq } from "@/components/linked-answer";
import { STANDARD_PRODUCTION_COPY } from "./customer-policy";

export type ServiceArea = {
  slug: string;
  city: string;
  heroPhoto: { src: string; alt: string; position: string };
  /** One paragraph of city-specific context (leagues, scene, delivery). */
  blurb: string;
  metro?: boolean;
  metaTitle?: string;
  metaDescription: string;
  h1?: string;
  intro: string;
  deepDive?: string[];
  process?: { t: string; d: string }[];
  delivery?: string;
  faqs: LinkedFaq[];
  /** Real jersey photos for the "Recent Custom Work" grid (full-photo tiles),
   *  instead of the generic catalog cutouts. Files live in /public/styles. */
  realPhotos?: { src: string; alt: string }[];
};

// Shared across metro pages: real jersey shots for "Recent Custom Work" and the
// ordering-process block (city name templated in). Keeps the city entries DRY.
const PORTFOLIO_PHOTOS = [
  { src: "/styles/basketball-reversible.jpg", alt: "Custom reversible basketball uniform, black and royal blue, made by Slugger Athletics" },
  { src: "/styles/basketball-pink-sets.jpg", alt: "Custom sublimated basketball uniforms, pink jersey and shorts sets by Slugger Athletics" },
  { src: "/styles/soccer-kit-black.jpg", alt: "Custom sublimated soccer kit, black and white striped jersey and shorts by Slugger Athletics" },
  { src: "/styles/football-game-jersey.jpg", alt: "Custom sublimated football game jersey by Slugger Athletics" },
];

const metroProcess = (city: string) => [
  { t: "1. Free design mockup", d: "Send your logo, team colors or a sketch. Review the placement of names, numbers and sponsors and request changes before you pay." },
  { t: "2. Share the roster link", d: "Once you approve the design, players or parents can enter their own sizes, names and numbers. Check spelling and quantities before submitting." },
  { t: "3. Payment and production", d: `Standard team orders can start with a 50% deposit. ${STANDARD_PRODUCTION_COPY}` },
  { t: `4. Delivery to ${city}`, d: "Confirm the shipping address and allow time for carrier transit. Ask about a free team store if families want to order additional gear." },
];

const commonFaqs = (city: string): LinkedFaq[] => [
  {
    q: `How much do custom uniforms cost in ${city}?`,
    a: "Sublimated crew jerseys start at $28, including the design, names and numbers. Standard V-necks are $30, two-button jerseys $32, full-button jerseys $35 and quarter-zips $40. Compare team pricing for your sport before adding pants or embroidered hats.",
    links: { "team pricing": "/pricing", "embroidered hats": "/custom-hats" },
  },
  {
    q: "How many pieces do we need per design?",
    a: "Plan for at least six custom jerseys per design. Embroidered hats also have a six-piece minimum per design. If you need multiple designs or specialty items, send your quantities so we can check each minimum.",
    links: { "custom jerseys": "/custom-sublimated-jerseys", "Embroidered hats": "/custom-hats" },
  },
  {
    q: `Can we order from ${city} without driving to Ocala?`,
    a: `Yes. Request a free design online with your team colors, sport and estimated quantity. Review the proof and collect player sizes online, then have your order shipped to ${city}.`,
    links: { "Request a free design": "/design#team-brief" },
  },
  {
    q: `How long does a ${city} uniform order take?`,
    a: `${STANDARD_PRODUCTION_COPY} Allow extra time for shipping to ${city}. For full team orders, confirmed two-week rush production requires full payment and costs $100 for 1–49 pieces or $150 for 50 or more, including shipping. Check shipping and turnaround times before choosing a deadline.`,
    links: { "shipping and turnaround times": "/shipping" },
  },
];

export const SERVICE_AREAS: ServiceArea[] = [
  {
    slug: "orlando",
    heroPhoto: { src: "/media/455824800_1420343798631403_2155812645751668072_n.jpg", alt: "Runner sliding home past the catcher in a youth baseball game", position: "50% 58%" },
    city: "Orlando",
    metro: true,
    metaTitle: "Custom Sports Uniforms Orlando FL | Slugger Athletics",
    h1: "Custom Sports Uniforms in Orlando, FL",
    metaDescription: "Order custom team uniforms for Orlando leagues and travel teams. Compare jersey styles, share a roster with families and review a free design before ordering.",
    intro: "Planning uniforms for an Orlando league? Start with the number of teams, their colors and the pieces each group needs. We design custom jerseys in Ocala and embroider matching hats in house. You can review the artwork online before placing an order.",
    blurb: "For an Orlando program with several age groups, list each team and its colors separately. If the teams share a sponsor, send the logo once and tell us where it belongs on each jersey.",
    deepDive: [
      "For basketball, choose between a reversible jersey and two separate tops. A reversible gives each player a light and dark side in one piece. For soccer, tell us which players need a goalkeeper color so you can check the contrast on the proof.",
      "Use a separate roster for each squad if numbers repeat across age groups. The sample number on the design shows placement. Your final roster supplies each player’s size, number and name.",
    ],
    process: metroProcess("Orlando"),
    delivery: "Send us your Orlando delivery ZIP code and the date the team needs its uniforms. Allow time for the coach to distribute them before the first game.",
    realPhotos: PORTFOLIO_PHOTOS,
    faqs: [
      {
        q: "Can we get one quote for several Orlando teams?",
        a: "Yes. Request a league uniform quote with the number of teams, estimated players per team and the styles you need. List different colors and sponsor logos by team so we can confirm each design minimum.",
        links: { "league uniform quote": "/league-uniform-packages" },
      },
      {
        q: "What sports can we outfit through one program?",
        a: "You can order reversible basketball uniforms for one squad and soccer kits for another. Include a separate player count for each sport and note which pieces the coaches need.",
        links: { "reversible basketball uniforms": "/custom-basketball-uniforms", "soccer kits": "/custom-soccer-uniforms" },
      },
      {
        q: "How do the names and numbers go on the shirts?",
        a: "For sublimated jerseys, the names, numbers and logos are dyed into the fabric along with the background. Check placement on the proof and spelling on the roster.",
        links: { "sublimated jerseys": "/custom-sublimated-jerseys" },
      },
      ...commonFaqs("Orlando"),
    ],
  },
  {
    slug: "tampa",
    heroPhoto: { src: "/media/455167455_1472131353675389_758860667722073596_n.jpg", alt: "Infielder reaching for a tag at the base", position: "46% 35%" },
    city: "Tampa",
    metro: true,
    metaTitle: "Custom Sports Uniforms Tampa FL | Slugger Athletics",
    h1: "Custom Sports Uniforms in Tampa, FL",
    metaDescription: "Compare custom baseball and softball uniforms for Tampa teams. Choose jersey cuts, pants and embroidered caps, then request a free home or away design.",
    intro: "Outfitting a Tampa travel team for home and away games? Choose matching jerseys, pants and embroidered hats or order just the pieces you need. We’ll show your colors and player numbers on a free design proof.",
    blurb: "Your team can keep the pants it already owns. Send a photo with your uniform request and tell us which colors need to work with both jerseys. We can price the tops separately from the caps and pants.",
    deepDive: [
      "For a home and away order, list the number of light and dark jerseys separately. If players need both, check that the number on each shirt is easy to read against its background.",
      "Coaches may only need a jersey and hat. Give us a separate coach count so those orders stay out of the player pants total. A free team store can handle optional family gear.",
    ],
    process: metroProcess("Tampa"),
    delivery: "If your Tampa team travels for its opener, give us the date you leave and the shipping ZIP code. We’ll check the production schedule and estimated transit time before you order.",
    realPhotos: PORTFOLIO_PHOTOS,
    faqs: [
      {
        q: "Can our Tampa travel team order home and away jerseys?",
        a: "Yes. Compare full-button baseball jerseys or softball jersey cuts and send quantities for each color. Tell us if you need one shared set of pants or separate pants for each look.",
        links: { "full-button baseball jerseys": "/custom-baseball-uniforms", "softball jersey cuts": "/custom-softball-uniforms" },
      },
      ...commonFaqs("Tampa"),
    ],
  },
  {
    slug: "st-petersburg",
    heroPhoto: { src: "/media/449725468_851891273080227_6026313470500103264_n.jpg", alt: "Black pinstripe jersey with lavender lettering and a player number", position: "50% 33%" },
    city: "St. Petersburg",
    metro: true,
    metaTitle: "Custom Sports Uniforms St. Petersburg FL | Slugger Athletics",
    h1: "Custom Sports Uniforms in St. Petersburg, FL",
    metaDescription: "Custom softball uniforms and team jerseys for St. Petersburg, FL. Compare racerback and sleeved styles, add sponsor logos and see a free design proof.",
    intro: "Build a uniform for your St. Petersburg team around the cut your players prefer. Compare racerback, sleeveless and short-sleeve softball jerseys or outfit a baseball roster with button-front tops and coordinating hats.",
    blurb: "For a St. Pete rec league, send your sponsor artwork and any league rules for names and numbers. We can show you how the logo fits next to the team name before you collect everyone’s sizes.",
    deepDive: [
      "A sleeve sponsor may need a different position on a racerback. Mark the artwork that should stay the same across the team and ask to see each cut before approving the design.",
      "For a team that wears both youth and adult sizes, measure a jersey that fits well and compare its width and length with the appropriate chart. Include the cut and size for each player on the final roster.",
    ],
    process: metroProcess("St. Petersburg"),
    delivery: "If one coach is receiving the order for the entire team in St. Petersburg, use that delivery address for the shipping estimate. Confirm the deadline before collecting payments.",
    realPhotos: PORTFOLIO_PHOTOS,
    faqs: [
      {
        q: "Can players on our St. Pete softball team choose different cuts?",
        a: "We offer racerback, sleeveless and short-sleeve softball jerseys. Send the quantity for each cut so we can confirm minimums and logo placement. Have players check the size guide before submitting the roster.",
        links: { "softball jerseys": "/custom-softball-uniforms", "size guide": "/size-guide#jerseys" },
      },
      ...commonFaqs("St. Petersburg"),
    ],
  },
  {
    slug: "clearwater",
    heroPhoto: { src: "/sports/teams/bowling-clearwater-legacy.webp", alt: "Clearwater Legacy bowling shirt with a coastal palm tree design", position: "50% 43%" },
    city: "Clearwater",
    metro: true,
    metaTitle: "Custom Sports Uniforms Clearwater FL | Slugger Athletics",
    h1: "Custom Sports Uniforms in Clearwater, FL",
    metaDescription: "Custom bowling shirts and team jerseys for Clearwater, FL. Choose a crew neck or camp collar, add player nicknames and sponsor logos, and review a free proof.",
    intro: "See how your league colors look on a custom bowling shirt like the Clearwater Legacy design above. Choose a crew neck or a full-button camp collar, then add player names, nicknames and sponsor artwork.",
    blurb: "Ordering for multiple Clearwater league teams? Send the team names and shirt counts by color. We’ll check the minimum for each design and show you the artwork before you finalize the roster.",
    deepDive: [
      "The collar and button opening affect where a logo sits on the front of a bowling shirt. Let us know if the team name needs to stretch across the chest or if you prefer a smaller chest logo and a larger back design.",
      "If you’re adding shirts to an existing set, include a clear photo of the original, any color codes and your previous order number. Screen colors can vary, so ask about a sample if the shade is important.",
    ],
    process: metroProcess("Clearwater"),
    delivery: "For a Clearwater tournament, work back from the date your bowlers need their shirts in hand. Include your destination ZIP code so we can check transit time as well as production.",
    realPhotos: PORTFOLIO_PHOTOS,
    faqs: [
      {
        q: "Can we put a sponsor on the sleeve of a bowling shirt?",
        a: "Yes. On custom bowling shirts, sublimated sponsor artwork is included. Tell us which sleeve to use from the player’s perspective and whether you want a nickname across the back.",
        links: { "custom bowling shirts": "/custom-bowling-shirts" },
      },
      {
        q: "Can you match the colors of our current jerseys?",
        a: "Send the color codes and a photo of your existing jersey. If you need to see the shade on fabric, request a custom-color sample and we’ll confirm price and availability.",
        links: { "custom-color sample": "/jersey-samples" },
      },
      ...commonFaqs("Clearwater"),
    ],
  },
  {
    slug: "lakeland",
    heroPhoto: { src: "/media/455635129_1549588292324525_1591157103506782135_n.jpg", alt: "Baseball teammates in white and red jerseys meeting at the plate", position: "50% 2%" },
    city: "Lakeland",
    metro: true,
    metaTitle: "Custom Sports Uniforms Lakeland FL | Slugger Athletics",
    h1: "Custom Sports Uniforms in Lakeland, FL",
    metaDescription: "Get custom jerseys and team uniforms for Lakeland, FL. Compare baseball options, check youth sizing and request a free proof with shipping or Ocala pickup.",
    intro: "Putting together a youth baseball order in Lakeland? Compare crew neck, two-button and full-button jerseys. We can add custom pants and embroidered caps, with separate quantities for players and coaches.",
    blurb: "For a Polk County team with both returning players and first-time buyers, start with a list of who needs which pieces. A player replacing a jersey may already have the right pants and hat.",
    deepDive: [
      "Use the player’s view when specifying a sleeve for a flag or sponsor. On a front-facing proof, the player’s left sleeve appears on the right side of the image. Check both views before you approve.",
      "Coaches can wear a team jersey with a blank back while the players have names and numbers. Note any blank backs on the roster so the print file reflects that choice.",
    ],
    process: metroProcess("Lakeland"),
    delivery: "Choose shipping to Lakeland or arrange pickup at the Ocala shop. For pickup, wait for confirmation that the complete order is ready before making the trip.",
    realPhotos: PORTFOLIO_PHOTOS,
    faqs: [
      {
        q: "Can we order baseball jerseys without buying new pants?",
        a: "Yes. Compare baseball jersey styles and tell us which colors your players already wear. If a few players need pants, include those quantities separately for a quote.",
        links: { "baseball jersey styles": "/custom-baseball-uniforms" },
      },
      {
        q: "Where can a Lakeland coach pick up the uniforms?",
        a: "Pickup is at our Ocala shop. Contact Slugger to arrange pickup or send your Lakeland ZIP code for a shipping estimate.",
        links: { "Contact Slugger": "/contact" },
      },
      ...commonFaqs("Lakeland"),
    ],
  },
  {
    slug: "kissimmee",
    heroPhoto: { src: "/media/454974499_429663400085317_9075028255649884947_n.jpg", alt: "Catcher in red protective gear making a play at home plate", position: "47% 10%" },
    city: "Kissimmee",
    metro: true,
    metaTitle: "Custom Sports Uniforms Kissimmee FL | Slugger Athletics",
    h1: "Custom Sports Uniforms in Kissimmee, FL",
    metaDescription: "Order custom team uniforms for a Kissimmee tournament. Compare flag football and soccer kits, review free artwork and check production and shipping times.",
    intro: "Traveling to Kissimmee for a tournament? Tell us your sport, team colors, roster count and departure date. We’ll put together a free uniform proof and check how much time you have for production and shipping.",
    blurb: "If your players are coming from several towns, choose one contact to check the artwork and final roster. Players can enter their own sizes and numbers online before the team travels to Kissimmee.",
    deepDive: [
      "For a flag football tournament, check the organizer’s rules for jersey numbers, pockets and belt visibility. Send those requirements with your team colors so we can review the cut and artwork together.",
      "For soccer, note any light and dark shirt requirements and identify the goalkeeper’s kit. Include a count for each color and confirm player numbers against the final tournament roster.",
    ],
    process: metroProcess("Kissimmee"),
    delivery: "If your team leaves for Kissimmee on Thursday for a Saturday game, use the day you need the gear before departure as your deadline. Send your shipping ZIP code with the request.",
    realPhotos: PORTFOLIO_PHOTOS,
    faqs: [
      {
        q: "How do we order uniforms for a Kissimmee tournament?",
        a: "Choose flag football uniforms or soccer kits and share the event rules, quantities and date you leave. List both colors if your league requires light and dark shirts.",
        links: { "flag football uniforms": "/custom-flag-football-uniforms", "soccer kits": "/custom-soccer-uniforms" },
      },
      ...commonFaqs("Kissimmee"),
    ],
  },
  {
    slug: "clermont",
    heroPhoto: { src: "/media/455420847_1214903632972187_5302803729544561429_n.jpg", alt: "Batter following through on a swing in a dark team jersey", position: "42% 41%" },
    city: "Clermont",
    metro: true,
    metaTitle: "Custom Sports Uniforms Clermont FL | Slugger Athletics",
    h1: "Custom Sports Uniforms in Clermont, FL",
    metaDescription: "Compare custom football jerseys and team uniforms for Clermont, FL. Choose a fit for pads or flag play, request a free design and arrange shipping or Ocala pickup.",
    intro: "Ordering football jerseys in Clermont? Tell us whether players wear shoulder pads, play flag football or need practice shirts. We’ll use that information to recommend a fit and show the team artwork before you order.",
    blurb: "For a Lake County program, one logo can appear on several types of gear. Separate your game roster from the coaches and practice shirt counts so each piece is quoted for its actual use.",
    deepDive: [
      "Players who wear pads need room in the shoulders. A flag football player may prefer a closer fit with a clear space at the waist for the belt. Check the intended use with each coach before collecting sizes.",
      "For multi-team programs, include the division and team color on each roster. Review the number placement and contrast on every version before you send it to the players.",
    ],
    process: metroProcess("Clermont"),
    delivery: "Choose shipping to Clermont or ask us to arrange pickup at our Ocala shop. Share your first game date so we can check the schedule before you place the order.",
    realPhotos: PORTFOLIO_PHOTOS,
    faqs: [
      {
        q: "Do we need the same jersey for tackle and flag football?",
        a: "For tackle, choose a football jersey cut for shoulder pads. Flag football uniforms use a different fit. Tell us which version each division needs when you request a quote.",
        links: { "football jersey cut for shoulder pads": "/custom-football-uniforms", "Flag football uniforms": "/custom-flag-football-uniforms" },
      },
      {
        q: "Where is the nearest Slugger pickup location for Clermont teams?",
        a: "Our shop is in Ocala. Contact us to arrange pickup there or ask about shipping to your Clermont address.",
        links: { "Contact us": "/contact" },
      },
      ...commonFaqs("Clermont"),
    ],
  },
  {
    slug: "the-villages",
    heroPhoto: { src: "/media/DSCF3183-scaled.jpg", alt: "Softball players in bright tropical jerseys walking off the diamond", position: "50% 56%" },
    city: "The Villages",
    metaDescription: "Order softball uniforms and pickleball shirts for The Villages, FL. Review a free design, add names and numbers and arrange shipping or Ocala pickup.",
    intro: "For a softball league or pickleball group in The Villages, start with your team colors and a count of players. We can show the team name, sponsor and player numbers together on a free proof.",
    blurb: "If a new softball sponsor is joining your league this season, send a photo of last year’s jersey and the updated logo. Tell us which colors to keep so the new shirts coordinate with the hats and pants you already have.",
    faqs: [
      {
        q: "Can we put a sponsor on our softball jerseys?",
        a: "Yes. Send the sponsor artwork and any league placement rules for your softball uniforms. Check the logo size and the space around the player number on your proof.",
        links: { "softball uniforms": "/custom-softball-uniforms" },
      },
      {
        q: "Can our doubles partners order matching shirts?",
        a: "Yes, subject to the design minimum. Combine pairs using the same design for your custom pickleball shirts and list the name each player wants on the back.",
        links: { "custom pickleball shirts": "/custom-pickleball-shirts" },
      },
      ...commonFaqs("The Villages"),
    ],
  },
  {
    slug: "gainesville",
    heroPhoto: { src: "/media/449776094_511337798004253_1781339784976090823_n.jpg", alt: "Blue team caps with raised embroidered initials", position: "50% 50%" },
    city: "Gainesville",
    metaDescription: "Get custom uniforms for Gainesville club and intramural teams. Compare kickball jerseys and flag football sets, then share one roster link with your players.",
    intro: "Ordering for a Gainesville club or intramural team? We can design a jersey around your team name, colors and game requirements. Review the proof together before collecting final sizes.",
    blurb: "If your Gainesville players are split between campus and home during a break, send everyone the roster link. Each player can enter a size, name and number online. Choose a delivery address where someone can receive the order before your first game.",
    faqs: [
      {
        q: "Do we need shorts with our intramural jerseys?",
        a: "Check your league rules first. You can request kickball jerseys on their own. For flag football uniforms, check whether shorts need to be pocketless and tell us if you need belts.",
        links: { "kickball jerseys": "/custom-kickball-jerseys", "flag football uniforms": "/custom-flag-football-uniforms" },
      },
      ...commonFaqs("Gainesville"),
    ],
  },
  {
    slug: "belleview",
    heroPhoto: { src: "/media/454795836_1475977219725956_170822776248267207_n.jpg", alt: "Youth baseball teammates in matching caps and jerseys", position: "50% 5%" },
    city: "Belleview",
    metaDescription: "Plan youth baseball uniforms and matching embroidered hats for Belleview, FL. Check sizes with parents, review a free proof and ask about pickup in Ocala.",
    intro: "Belleview youth teams can order custom baseball jerseys, pants and embroidered caps separately. Let us know what each player needs and whether you would like to pick up the order in Ocala.",
    blurb: "For a Belleview roster that spans youth and adult sizes, ask parents to measure a jersey that fits and compare it with the chart for the chosen cut. Record cap sizes separately so you can check both lists before ordering.",
    faqs: [
      {
        q: "How do I choose caps for a youth baseball team?",
        a: "Start with the colors on your baseball uniforms. Measure each player’s head and compare it with the hat size chart. Ask us to confirm the smallest and largest sizes in your chosen color before ordering.",
        links: { "baseball uniforms": "/custom-baseball-uniforms", "hat size chart": "/size-guide#hats" },
      },
      ...commonFaqs("Belleview"),
    ],
  },
  {
    slug: "summerfield",
    heroPhoto: { src: "/media/SA-4434-1-scaled.jpg", alt: "Black and teal Slugger Athletics cap with embroidered lettering", position: "50% 50%" },
    city: "Summerfield",
    metaDescription: "Design custom jerseys and matching caps for Summerfield, FL teams. Compare embroidery and printed designs, review a free mockup and plan Ocala pickup.",
    intro: "Summerfield teams can coordinate a custom jersey with a cap embroidered in Ocala. Send the jersey artwork and the cap color you have in mind so we can show how the two pieces look together.",
    blurb: "An intricate team crest can be easy to read across a jersey but hard to see on a cap. Ask us to show a simpler version of the mark for the hat. If you plan to collect both items in Ocala, confirm when the full order will be ready.",
    faqs: [
      {
        q: "Can the same logo go on our shirts and hats?",
        a: "Yes. On sublimated jerseys, the logo is printed as part of the design. For embroidered caps, we check thin lines and small letters before stitching. If you want an all-over printed hat, ask for a separate quote and minimum.",
        links: { "sublimated jerseys": "/custom-sublimated-jerseys", "embroidered caps": "/custom-hats" },
      },
      ...commonFaqs("Summerfield"),
    ],
  },
  {
    slug: "dunnellon",
    heroPhoto: { src: "/media/455039895_3878036265809976_8056806344988691991_n-scaled.jpg", alt: "Young ballplayer in an American Outlaws jersey and cap", position: "50% 0%" },
    city: "Dunnellon",
    metaDescription: "Compare jersey samples and custom team uniforms for Dunnellon, FL. Check fit, colors and player sizes before ordering with Slugger Athletics in Ocala.",
    intro: "Dunnellon coaches can review a free design online and request samples before committing to a team order. Start with your preferred jersey style and tell us which sizes you need to compare.",
    blurb: "If you are organizing a fitting at practice in Dunnellon, ask us which sample sizes are available and when they can arrive. Leave time for anyone who misses practice to check measurements before you submit the roster.",
    faqs: [
      {
        q: "Can we see the fabric and team colors before ordering?",
        a: "Ask about jersey samples for fit and fabric, or request a sample with your own artwork to check colors. Confirm sample costs and timing first. The jersey size guide can help players who miss the fitting.",
        links: { "jersey samples": "/jersey-samples", "jersey size guide": "/size-guide#jerseys" },
      },
      ...commonFaqs("Dunnellon"),
    ],
  },
  {
    slug: "leesburg",
    heroPhoto: { src: "/media/455635677_1798955574182592_5115118593317492601_n.jpg", alt: "Pitcher in a navy team uniform delivering a pitch", position: "50% 0%" },
    city: "Leesburg",
    metaDescription: "Plan home and away jerseys for Leesburg and Lake County teams. Compare baseball styles, collect player sizes and set up a free online team store.",
    intro: "For Leesburg and Lake County teams ordering home and away uniforms, send both color schemes and the number of each jersey you need. We can show both designs for review before you finalize the roster.",
    blurb: "If some players need only the away jersey, mark the quantity for each design next to each player’s name. Check the totals against the team quote and confirm whether you prefer delivery to Leesburg or pickup in Ocala.",
    faqs: [
      {
        q: "Can we order two jersey colors with one pair of pants?",
        a: "Yes. Compare baseball uniform styles, then request two jersey designs and one pair of pants per player. Include the pants color so you can review both tops against it.",
        links: { "baseball uniform styles": "/custom-baseball-uniforms" },
      },
      {
        q: "Can families order supporter gear separately?",
        a: "Yes. Ask us to set up a free team store so families can order their own gear. Keep the game uniforms on the team roster and confirm the store delivery schedule separately.",
        links: { "free team store": "/team-stores" },
      },
      ...commonFaqs("Leesburg"),
    ],
  },
];

export function getServiceArea(slug: string): ServiceArea | undefined {
  return SERVICE_AREAS.find((a) => a.slug === slug);
}
