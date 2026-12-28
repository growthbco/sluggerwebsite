import { SPORT_PAGES } from "@/lib/sport-pages";
import { PRICE_LIST } from "@/lib/pricing";
import { teamJerseys } from "@/lib/custom-team-catalog";

export const dynamic = "force-static";
export const revalidate = 86400; // rebuild daily

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com").replace(/\/+$/, "");
const money = (c: number) => `$${(c / 100).toFixed(0)}`;

// /llms.txt - a concise, factual summary for AI crawlers (ChatGPT, Perplexity,
// Google AI). Generated from the live sport pages so prices never drift. Flag
// football is listed first (our fastest-growing search source).
export function GET() {
  const order = ["custom-flag-football-uniforms", "custom-football-uniforms"];
  const pages = [...SPORT_PAGES].sort((a, b) => {
    const ia = order.indexOf(a.slug), ib = order.indexOf(b.slug);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });

  const sections = pages
    .map((p) => {
      const prices = (p.pricing ?? []).map((x) => `${x.label} ${money(x.cents)}`).join(", ");
      const faq = (p.faqs ?? [])[0];
      return [
        `## ${p.h1}`,
        prices ? `Pricing: ${prices}.` : "",
        p.sport === "Baseball" ? `Baseball jerseys, pants and hats are priced separately. For a custom team quote, contact the shop with styles and quantities: ${SITE}/contact` : "",
        faq ? `${faq.q} ${faq.a}` : "",
        ...teamJerseys.filter((item) => item.sport === p.sport).map((item) =>
          `${item.name} at ${money(item.unitCents)} each, ${money(item.minimumCents)} for the ${item.minimum}-shirt minimum per design before tax and shipping. ${SITE}${item.path}`),
        `${SITE}/${p.slug}`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  const body = `# Slugger Athletics

> Slugger Athletics designs custom team uniforms in Ocala, Florida, with local pickup and nationwide US shipping. Jersey artwork, individual player names and numbers are included in standard sublimated team jersey pricing. Custom jerseys and embroidered hats start at 6 per design. Cheer uniforms require 12 sets.

## Ordering a team design
- Request a free proof using a sketch, logo, photo or AI-generated concept: ${SITE}/design
- Compare jersey styles, team minimums and roster steps: ${SITE}/team-uniforms
- Check sample availability and cost: ${SITE}/jersey-samples
- Production and shipping information: ${SITE}/shipping

## Contact
- Text: (352) 414-7270
- Email: apparel@sluggerathletics.com
- Location: Ocala, Florida
- Contact: ${SITE}/contact
- Ordering FAQ: ${SITE}/faq
- Team stores: ${SITE}/team-stores
- Order flow: free design mockup, then the production clock starts after final design approval, final roster submission, and payment. Standard orders can start with a 50% deposit and target 3 weeks. Confirmed Rush ($100 for 1–49 pieces; $150 for 50+ pieces) requires full payment before production, includes direct shipping, and targets 2 weeks; carrier transit follows production. Shorter deadlines require a custom priority review.

${sections}

## Merchandise prices per piece before applicable tax and shipping
${PRICE_LIST.map((g) => `### ${g.group}\n` + g.rows.map((r) => `- ${r.item}: ${money(r.priceCents)}${r.note ? ` (${r.note})` : ""}`).join("\n")).join("\n")}
Full price list: ${SITE}/pricing

## Design your own
- AI jersey maker (first concept free): ${SITE}/custom-jersey-maker
- Custom team jackets: ${SITE}/custom-jackets
- Custom team hoodies: ${SITE}/custom-hoodies
- Services: ${SITE}/services
- Embroidery: ${SITE}/embroidery
- Custom embroidered hats: ${SITE}/custom-hats
- Custom beanies: ${SITE}/custom-beanies
`;

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
