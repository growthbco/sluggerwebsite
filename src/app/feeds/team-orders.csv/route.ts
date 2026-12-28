import { teamJerseys } from "@/lib/custom-team-catalog";

export const dynamic = "force-static";

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

// A full US discovery snapshot. The minimum order is the priced item.
// Made-to-order garments have no on-hand stock count or instant checkout.
export function GET() {
  const origin = "https://sluggerathletics.com";
  const offers = teamJerseys.map((item) => ({
    item_id: `sa-team-${item.slug}-${item.minimum}`,
    title: item.title,
    description: item.description,
    url: origin + item.path,
    brand: "Slugger Athletics",
    seller_name: "Slugger Athletics",
    image_url: origin + item.image,
    availability: "unknown",
    price: (item.minimumCents / 100).toFixed(2) + " USD",
    target_countries: "US",
    product_category: "Apparel & Accessories > Clothing > Activewear > Team Jerseys",
    condition: "new",
    is_eligible_search: "true",
    is_eligible_checkout: "false",
    is_ads_eligible: "false",
  }));
  const rows = [Object.keys(offers[0]), ...offers.map((offer) => Object.values(offer))];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "X-Robots-Tag": "noindex",
  } });
}
