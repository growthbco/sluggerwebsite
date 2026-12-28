// Public team jerseys only. No retail inventory, private stores, requests or roster data.
// One listing represents the smallest order of ONE style with a single design.
import { approvedJerseyKey } from "@/lib/design-jersey";
import { fabricFor, minPiecesForItems } from "@/lib/order-items";
import { itemPriceCents } from "@/lib/team-order-pricing";
import { formatDollars } from "@/lib/pricing";

const sports = {
  Baseball: "custom-baseball-uniforms",
  Softball: "custom-softball-uniforms",
  Bowling: "custom-bowling-shirts",
  Soccer: "custom-soccer-uniforms",
  Football: "custom-football-uniforms",
  "Flag Football": "custom-flag-football-uniforms",
  Hockey: "custom-hockey-jerseys",
};

type Style = {
  slug: string;
  sport: keyof typeof sports;
  style: "Crew neck" | "V-neck" | "Full-button" | "Bowling Shirt (Camp Collar)"
    | "Football (Regular Fit)" | "Football (Over Pads)" | "Flag Football Jersey" | "Hockey Jersey";
  name: string;
  photo: string;
  example: string;
  detail: string;
};

const styles: Style[] = [
  {
    slug: "baseball-crew-neck", sport: "Baseball", style: "Crew neck",
    name: "Crew-neck baseball jerseys", photo: "rockets",
    example: "The Rockets crew-neck jersey with a blue and orange fade, team script and front number.",
    detail: "A round neckline and uninterrupted chest give a script logo room to run across the front. Choose mesh or dry-fit and tell us where to place each player’s number.",
  },
  {
    slug: "baseball-v-neck", sport: "Baseball", style: "V-neck",
    name: "V-neck baseball jerseys", photo: "hardballers",
    example: "Hardballers V-neck jerseys with a navy-to-red fade and white pinstripes.",
    detail: "A pullover with a V-shaped collar and a continuous front. Send your team colors and sleeve details. We’ll show how your lettering and back numbers read against the pattern.",
  },
  {
    slug: "baseball-full-button", sport: "Baseball", style: "Full-button",
    name: "Full-button baseball jerseys", photo: "baseball-gu-all-stars",
    example: "Red GU All Stars baseball jersey with white piping and a full button front.",
    detail: "The jersey opens down the front. Review how your team name lines up across the buttons, or choose a left-chest mark. Tell us if you want contrasting piping or sleeve bands.",
  },
  {
    slug: "softball-crew-neck", sport: "Softball", style: "Crew neck",
    name: "Crew-neck softball jerseys", photo: "softball-six-sigma",
    example: "White and blue softball jersey with a crew neck and diagonal graphics.",
    detail: "A round-neck pullover with no buttons across the artwork. Send the team mark, your preferred sleeve graphics and any sponsor logos you’d like on the proof.",
  },
  {
    slug: "softball-v-neck", sport: "Softball", style: "V-neck",
    name: "V-neck softball jerseys", photo: "softball-disciples",
    example: "Purple and black Disciples softball jersey with contrast V-neck trim.",
    detail: "Contrast trim can pick up a team color around the neckline and sleeves. Check the front number and team name together on the proof before filling in the roster.",
  },
  {
    slug: "bowling-camp-collar", sport: "Bowling", style: "Bowling Shirt (Camp Collar)",
    name: "Camp-collar bowling shirts", photo: "bowling-pin-pals",
    example: "Pin Pals bowling shirts with a full button front, mint panels and black collars.",
    detail: "A full-button microfiber shirt with a fold-over camp collar. Send player names or nicknames for the chest and a team logo for the back. Include any league rules for sponsor placement.",
  },
  {
    slug: "soccer-crew-neck", sport: "Soccer", style: "Crew neck",
    name: "Crew-neck soccer jerseys", photo: "soccer-verde-cotalo",
    example: "Green and black crew-neck soccer jersey with a club crest and a mountain graphic.",
    detail: "Place your club crest on the chest and send any sponsor artwork for the front. List a different goalkeeper color separately so we can confirm the minimum for that design.",
  },
  {
    slug: "bowling-crew-neck", sport: "Bowling", style: "Crew neck",
    name: "Crew-neck bowling jerseys", photo: "bowling-misfits",
    example: "Black Misfits bowling jersey with neon artwork and a round collar.",
    detail: "A lightweight mesh or dry-fit pullover with a round neck. Send your league colors, player names and sponsor artwork. For a button front in microfiber, choose the camp-collar shirt.",
  },
  {
    slug: "football-regular-fit", sport: "Football", style: "Football (Regular Fit)",
    name: "Regular-fit football jerseys", photo: "football-palms",
    example: "Custom football jersey with palm tree artwork.",
    detail: "Choose regular fit for players who play without shoulder pads. We’ll work your team colors, lettering and numbers into the design. For tackle teams wearing shoulder pads, choose the over-pads cut.",
  },
  {
    slug: "football-over-pads", sport: "Football", style: "Football (Over Pads)",
    name: "Over-pads football jerseys", photo: "football",
    example: "Red Georgia football jersey with a cut for shoulder pads.",
    detail: "This cut gives players room to wear shoulder pads. Tell us which age group you coach and where your league requires numbers so we can show the placement on the proof.",
  },
  {
    slug: "flag-football-sleeveless", sport: "Flag Football", style: "Flag Football Jersey",
    name: "Sleeveless flag football jerseys", photo: "flag-unicorns",
    example: "Front and back of a pink sleeveless Unicorns flag football jersey.",
    detail: "A sleeveless stretch spandex top for flag football. The price covers the shirt alone. Add Shorts to the design request for matching spandex shorts at $28 more per player.",
  },
  {
    slug: "hockey-jerseys", sport: "Hockey", style: "Hockey Jersey",
    name: "Ice hockey jerseys", photo: "hockey-all-night-grooves",
    example: "Black All Night Grooves hockey jersey with a lace-up collar.",
    detail: "Choose a standard or lace-up collar. Tell us about shoulder patches, sleeve numbers and how you’ll wear the jersey over gear so we can confirm the layout and sizing with you.",
  },
];

export const teamJerseys = styles.map((entry) => {
  const itemKey = approvedJerseyKey(entry.style) ?? "jersey";
  const minimum = minPiecesForItems([itemKey]);
  const unitCents = itemPriceCents(itemKey, entry.style, false, fabricFor(entry.style, entry.sport));
  const minimumCents = minimum * unitCents;
  return {
    ...entry, itemKey, minimum, unitCents, minimumCents,
    title: `Custom ${entry.name.toLowerCase()} — ${minimum} shirts, one team design`,
    path: `/team-jerseys/${entry.slug}`,
    sportPath: `/${sports[entry.sport]}`,
    image: `/sports/teams/${entry.photo}.${entry.photo === "football-palms" ? "jpg" : "webp"}`,
    description: `Custom ${entry.name.toLowerCase()} at ${formatDollars(unitCents)} each, minimum ${minimum} per design. Mix sizes and add individual names and numbers. Approve your proof, then submit your roster and pay by invoice. Tax and shipping are separate.`,
  };
});

export function findTeamJersey(slug: unknown) {
  return teamJerseys.find((jersey) => jersey.slug === slug);
}
