import { PRICE_LIST, formatDollars } from "./pricing";
import { ITEM_TYPES } from "./order-items";

export const channels = {
  facebook: "Facebook",
  instagram: "Instagram",
  google: "Google Business Profile",
} as const;
export type Channel = keyof typeof channels;
export const platforms = Object.keys(channels) as Channel[];
export const limits = { facebook: 4000, instagram: 2200, google: 1500 };
export const stages = { draft: "Draft", ready: "Ready", posted: "Posted", skipped: "Skipped" };
export type Stage = keyof typeof stages;
export type Post = {
  channel: Channel;
  caption: string;
  artwork: string | null;
  market: string;
  stage: Stage;
  revision: number;
  postedAt: string | null;
  service: string;
};
export type Job = {
  id: string;
  reference: string;
  team: string;
  completed: string;
  pickup: boolean;
  sport: string;
  service: string;
  products: string[];
  price: string;
  market: string;
  images: string[];
};
export type Entry = Job & { posts: Record<Channel, Post> };
export type Change = { orderId: string; post: Post; permission: boolean };
export type Result = { post: Post } | { error: string };
export type OrderFacts = {
  id: string;
  reference: string;
  team: string;
  deliveredAt: Date;
  pickup: boolean;
  sport: string | null;
  items: string[] | null;
  style: string | null;
  city: string | null;
  region: string | null;
  images: (string | null)[];
};

const rates = new Map(PRICE_LIST.flatMap((g) => g.rows).map((r) => [r.item, r.priceCents]));
const shirtStyles: [RegExp, string, string][] = [
  [/full[ -]?button/i, "Full-button", "Full-Button Jersey"],
  [/two[ -]?button|2[ -]?button/i, "Two-button", "Two-Button Jersey"],
  [/v[ -]?neck/i, "V-neck", "V-Neck Jersey"],
  [/practice/i, "Practice", "Dry-Fit Practice Jersey"],
  [/quarter[ -]?zip/i, "Quarter-zip", "Quarter-Zip Jersey"],
  [/crew|round[ -]?neck/i, "Crew neck", "Round-Neck Jersey (any sport)"],
];
const priceNames: Record<string, string> = {
  practice_jersey: "Dry-Fit Practice Jersey",
  hockey_jersey: "Hockey Jersey",
  polo: "Custom Polo",
  polo_pin_dot: "Custom Polo",
  fitted_hat: "Fitted Hat",
  snapback_hat: "Snapback Hat",
  performance_hat: "Performance Cap",
  cheer_uniform: "Cheer Uniform (Set)",
  hoodie: "Hoodie",
  jacket: "Custom Jacket",
  long_pants: "Baseball / Softball Pants",
  shorts: "Shorts",
};
const sports = [
  "Baseball",
  "Softball",
  "Kickball",
  "Basketball",
  "Football",
  "Flag football",
  "Soccer",
  "Volleyball",
  "Hockey",
  "Bowling",
  "Pickleball",
  "Cheer",
  "Lacrosse",
  "Track",
  "Tennis",
  "Golf",
];
export function allowedArt(url: string | null): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      u.hostname.endsWith(".public.blob.vercel-storage.com") &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /\.(jpe?g|webp|png|avif)$/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}

export function jobFromOrder(o: OrderFacts): Job {
  // Use only public retail pricing and catalog labels. No invoice, discount,
  // customer identity, address line or roster data belongs in a caption.
  const sport =
    sports.find((x) => x.toLowerCase() === o.sport?.trim().replace(/[-_]/g, " ").toLowerCase()) || "Team";
  const items = [...new Set(o.items || [])].filter((k) => ITEM_TYPES.some((t) => t.key === k));
  const primary = items.includes("jersey") ? "jersey" : items[0];
  const style = shirtStyles.find(([pattern]) => pattern.test(o.style?.replace(/_/g, " ") || ""));
  const products = items.map((k) =>
    k === "jersey" && style ? style[1] + " jersey" : ITEM_TYPES.find((t) => t.key === k)!.label,
  );
  const hats = ["fitted_hat", "snapback_hat", "performance_hat"].includes(primary);
  const isShirt = primary === "jersey";
  const product = isShirt
    ? sport === "Bowling"
      ? "shirts"
      : "jerseys"
    : primary === "practice_jersey"
      ? "practice jerseys"
      : hats
        ? "hats"
        : primary === "flag_football_jersey" || primary === "hockey_jersey"
          ? "jerseys"
          : primary?.startsWith("cheer_uniform")
            ? "uniforms"
            : primary?.startsWith("polo")
              ? "polos"
              : primary === "hoodie"
                ? "hoodies"
                : "gear";
  const service = "Custom " + sport.toLowerCase() + " " + product;
  let rate = isShirt ? style?.[2] : priceNames[primary];
  if (isShirt && sport === "Bowling")
    rate = style?.[1] === "Full-button" ? "Bowling Shirt (full-button)" : undefined;
  if (isShirt && sport === "Basketball")
    rate = /reversible/i.test(o.style || "") ? "Reversible Basketball Uniform" : undefined;
  if (isShirt && ["Hockey", "Cheer", "Flag football"].includes(sport)) rate = undefined;
  const price = rate && rates.get(rate);
  const city = o.city?.trim(),
    region = o.region?.trim().toUpperCase();
  const market = o.pickup
    ? "Ocala, FL"
    : city && /^[\p{L} .’'-]{2,60}$/u.test(city) && region && /^[A-Z]{2}$/.test(region)
      ? city + ", " + region
      : "";
  return {
    id: o.id,
    reference: o.reference,
    team: o.team,
    completed: o.deliveredAt.toISOString(),
    sport,
    service,
    market,
    products,
    pickup: o.pickup,
    images: [...new Set(o.images.filter(allowedArt))],
    price: price && rate ? rate.replace(" (any sport)", "") + " · " + formatDollars(price) + " each" : "",
  };
}

export function makePost(job: Job, channel: Channel, market = job.market): Post {
  const where = market ? (job.pickup ? " in " : " for a team in ") + market : "";
  const first = job.service + where;
  const [item, amount] = job.price.split(" · ");
  const retail = amount ? item + " · " + amount + " before tax and shipping." : "";
  const tag = (v: string) => v.replace(/[^\p{L}0-9]/gu, "");
  const products = job.products.join(" • ");
  const caption = {
    facebook: [
      market
        ? (job.pickup ? "Picked up in " : "Delivered to ") +
          market +
          "! This team went with " +
          job.service.toLowerCase() +
          "."
        : first + " by Slugger Athletics.",
      products,
      retail,
      "What colors does your team wear? Send us your logo for a free mockup.\nsluggerathletics.com/design",
    ],
    instagram: [
      first + " 🏆",
      products,
      "Drop your team colors below or DM us for a free mockup.",
      [market && "#" + tag(market.split(",")[0]), "#" + tag(job.sport) + "Gear", "#SluggerAthletics"]
        .filter(Boolean)
        .join(" "),
    ],
    google: [
      first + ".",
      products,
      retail,
      "Slugger Athletics offers a free design proof before production. Request a mockup for your team.",
    ],
  }[channel]
    .filter(Boolean)
    .join("\n\n");
  return {
    channel,
    caption,
    market,
    service: job.service,
    stage: "draft",
    artwork: job.images[0] || null,
    revision: 0,
    postedAt: null,
  };
}

export function assemble(job: Job, saved: Post[] = []): Entry {
  const posts = {} as Entry["posts"];
  for (const c of platforms) posts[c] = saved.find((p) => p.channel === c) ?? makePost(job, c);
  return { ...job, posts };
}

export function checkChange(job: Job, previous: Post, next: Post, permission: boolean) {
  if (previous.revision !== next.revision) return "This draft changed. Reload before saving.";
  if (next.stage === "draft") return;
  if (next.stage === "skipped") return previous.stage === "draft" ? undefined : "Reopen the draft first.";
  if (next.stage === "posted") {
    if (
      previous.stage !== "ready" ||
      previous.caption !== next.caption ||
      previous.artwork !== next.artwork ||
      previous.market !== next.market
    )
      return "Review this version before marking it posted.";
  } else if (previous.stage !== "draft") return "Reopen the draft to review it again.";
  if (!next.caption.trim() || next.caption.length > limits[next.channel]) return "Check the caption length.";
  if (
    !/^\p{L}[\p{L} .’'-]{1,59}, [A-Z]{2}$/u.test(next.market) ||
    !next.caption.toLowerCase().includes(next.market.toLowerCase())
  )
    return "Use City, ST and include it in the caption.";
  if (next.artwork && !job.images.includes(next.artwork)) return "Choose a current approved proof.";
  if (next.channel === "instagram" && !next.artwork) return "Instagram needs an approved image.";
  if (next.stage === "ready" && next.artwork && !permission)
    return "Confirm permission to share this artwork.";
}

export function coverage(entries: Entry[]) {
  const groups = new Map<
    string,
    {
      market: string;
      service: string;
      posted: number;
      ready: number;
      draft: number;
      last: string;
      channels: Set<Channel>;
    }
  >();
  for (const e of entries)
    for (const p of Object.values(e.posts)) {
      if (!p.market || p.stage === "skipped") continue;
      const key = [p.market, p.service].join("|").toLowerCase().replace(/\s+/g, "");
      const row = groups.get(key) ?? {
        market: p.market,
        service: p.service,
        posted: 0,
        ready: 0,
        draft: 0,
        last: "",
        channels: new Set<Channel>(),
      };
      row[p.stage]++;
      if (p.postedAt && p.stage === "posted") {
        row.channels.add(p.channel);
        if (p.postedAt > row.last) row.last = p.postedAt;
      }
      groups.set(key, row);
    }
  return [...groups.values()].sort(
    (a, b) => b.last.localeCompare(a.last) || a.market.localeCompare(b.market),
  );
}
