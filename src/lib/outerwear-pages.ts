import type { Metadata } from "next";
import { STANDARD_PRODUCTION_COPY } from "@/lib/customer-policy";
import { formatDollars } from "@/lib/pricing";
import { itemPriceCents } from "@/lib/team-order-pricing";
import { minPiecesForItems } from "@/lib/order-items";

type Layer = "hoodie" | "lightweight_hoodie" | "jacket" | "pullover";
type Example = { src: string; alt: string };
type Question = { question: string; answer: string };

export type OuterwearPage = {
  slug: "custom-jackets" | "custom-hoodies";
  product: "Jacket" | "Hoodie";
  title: string;
  headline: string;
  description: string;
  intro: string;
  hero: Example & { width: number; height: number };
  styles: { key: Layer; name: string; description: string }[];
  photos: Example[];
  recommendation: string;
  fit: { text: string; href: string; label: string };
  faqs: Question[];
  related: { href: string; title: string };
};

export function outerwearPrice(key: Layer, quantity = 1) {
  return formatDollars(quantity * itemPriceCents(key));
}

const orderingFaqs: Question[] = [
  {
    question: "Can players have different sizes and names?",
    answer: "Yes. List each person’s size and the exact spelling of their name. For more than one design or colorway, include a count for each so we can check quantities before you order.",
  },
  {
    question: "What should I send for a free design?",
    answer: "Share your team name, colors, logo files, approximate quantity and any event date. We’ll send a digital proof so you can review the colors, lettering and placement before approving the design.",
  },
  {
    question: "How long does a team order take?",
    answer: `${STANDARD_PRODUCTION_COPY} Shipping takes additional time. Share your event date with your design request so we can check the schedule.`,
  },
];

export const JACKETS_PAGE: OuterwearPage = {
  slug: "custom-jackets",
  product: "Jacket",
  title: "Custom Team Jackets & Warm-Ups",
  headline: "Custom Team Jackets",
  description: `Custom team jackets with your logo and player names. Compare ${outerwearPrice("jacket")} full-zip warm-up jackets and ${outerwearPrice("pullover")} quarter-zip pullovers. Get a free design proof.`,
  intro: "Carry your uniform colors onto a full-zip warm-up jacket for players and coaches. Send us your crest or a photo of your current jersey and we’ll show you the front and back before you order.",
  hero: { src: "/outerwear/slugger-warmup-jacket-concept.png", alt: "Front and back of a black Slugger warm-up jacket with gold shoulder panels", width: 1254, height: 1254 },
  styles: [
    { key: "jacket", name: "Full-zip warm-up jacket", description: "An athletic layer for warm-ups and travel. A full-length zipper lets players take it off without pulling it over their heads." },
    { key: "pullover", name: "Quarter-zip pullover", description: "A shorter zipper at the collar leaves more room across the front for a team name or sponsor design." },
  ],
  photos: [
    { src: "/outerwear/diamond-boyz-zip-jacket.png", alt: "Gray Diamond Boyz full-zip jacket with a black chest logo and number 10" },
  ],
  recommendation: "For a full zip, place the crest on one side of the chest and a player number on the other. That keeps lettering clear of the zipper. The back gives you room for a larger team name.",
  fit: { text: "Tell us what players will wear underneath and which cut you prefer. Ask for the measurements for that style before collecting final sizes.", href: "/contact", label: "Ask about jacket sizing" },
  faqs: [
    { question: "How much are custom team jackets?", answer: `A warm-up jacket is ${outerwearPrice("jacket")} per piece. A quarter-zip pullover is ${outerwearPrice("pullover")}. Tax and shipping are additional.` },
    { question: "Which jacket should we choose for travel?", answer: "Choose the full zip for easy changes over a uniform. If you need protection from rain or winter weather, ask us to confirm the fabric and lining before ordering." },
    ...orderingFaqs,
  ],
  related: { href: "/custom-hoodies", title: "Explore custom team hoodies" },
};

export const HOODIES_PAGE: OuterwearPage = {
  slug: "custom-hoodies",
  product: "Hoodie",
  title: "Custom Hoodies for Teams | Heavyweight & Lightweight",
  headline: "Custom Team Hoodies",
  description: `Custom team hoodies from ${outerwearPrice("lightweight_hoodie")}. Compare lightweight and heavyweight styles, personalize player names and review a free design proof.`,
  intro: "Match your team’s jerseys with custom sublimated hoodies for players, coaches and supporters. Choose the weight for your season, then review your team colors and artwork on a free proof.",
  hero: { src: "/mockups/sa-teal-black-hoodie-hero.png", alt: "Front and back of a teal and black Slugger hoodie with white lettering", width: 1024, height: 1024 },
  styles: [
    { key: "lightweight_hoodie", name: "Lightweight hoodie", description: "A lighter pullover for mild days and travel. Choose this weight when players want to layer without much bulk." },
    { key: "hoodie", name: "Heavyweight hoodie", description: "A more substantial pullover for cool mornings at practice and evenings in the stands." },
  ],
  photos: [
    { src: "/outerwear/patriotic-baseball-hoodie.png", alt: "White team hoodie with navy stars and red baseball stitches" },
    { src: "/outerwear/elite-green-hoodies.png", alt: "Two green Elite team hoodies with black hoods and cuffs" },
  ],
  recommendation: "Check where the hood falls on the back of the garment. If players want a name visible when the hood is down, tell us before the first proof so the designer can leave enough room.",
  fit: { text: "Compare the width and length with a hoodie that already fits over your team shirt. Ask us to confirm the measurements for your chosen weight and youth sizes before finalizing the roster.", href: "/size-guide#hoodies", label: "View the hoodie size guide" },
  faqs: [
    { question: "How much are custom team hoodies?", answer: `Lightweight hoodies are ${outerwearPrice("lightweight_hoodie")} each. Heavyweight hoodies are ${outerwearPrice("hoodie")} each. Tax and shipping are additional.` },
    { question: "Can supporters use the same design as the players?", answer: "Yes. Include supporters in your quantity and tell us who needs a name or number and who wants the team artwork alone." },
    ...orderingFaqs,
  ],
  related: { href: "/custom-jackets", title: "Explore custom team jackets" },
};

export function outerwearMinimum(page: OuterwearPage) {
  return minPiecesForItems(page.styles.map((style) => style.key));
}

export function outerwearMetadata(page: OuterwearPage): Metadata {
  const url = `https://sluggerathletics.com/${page.slug}`;
  const { src, alt, width, height } = page.hero;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: `/${page.slug}` },
    openGraph: {
      type: "website",
      siteName: "Slugger Athletics",
      url,
      title: page.title,
      description: page.description,
      images: [{ url: src, alt, width, height }],
    },
    twitter: { card: "summary_large_image", title: page.title, description: page.description, images: [src] },
  };
}
