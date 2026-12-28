import { and, desc, eq, isNotNull, or, isNull, inArray, sql } from "drizzle-orm";
import { pgTable, primaryKey, text, uuid, integer, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { designRequests as designs, teamOrders as orders } from "@/db/schema";
import {
  assemble,
  checkChange,
  jobFromOrder,
  type Change,
  type Entry,
  type Post,
  type Result,
} from "./marketing";

const posts = pgTable(
  "marketing_posts",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    channel: text("channel").$type<Post["channel"]>().notNull(),
    caption: text("caption").notNull(),
    market: text("market").notNull(),
    service: text("service").notNull(),
    artwork: text("artwork"),
    stage: text("stage").$type<Post["stage"]>().notNull(),
    revision: integer("revision").notNull(),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.channel] })],
).enableRLS();

// Generate missing suggestions on read. Opening the queue never mutates orders
// or writes drafts, even if multiple staff members have it open.
export async function listMarketing(orderId?: string): Promise<Entry[]> {
  const db = getDb();
  const facts = await db
    .select({
      id: orders.id,
      reference: orders.reference,
      team: orders.teamName,
      sport: orders.sport,
      pickup: orders.localPickup,
      deliveredAt: orders.deliveredAt,
      items: orders.items,
      style: orders.jerseyStyle,
      city: sql<string | null>`${orders.shippingAddress} ->> 'city'`,
      region: sql<string | null>`${orders.shippingAddress} ->> 'state'`,
      image: orders.approvedDesignUrl,
      main: designs.approvedDesignUrl,
      options: designs.approvedDesignUrls,
      superseded: designs.supersededProofUrls,
    })
    .from(orders)
    .leftJoin(designs, eq(orders.designRequestId, designs.id))
    .where(
      and(
        isNotNull(orders.deliveredAt),
        eq(orders.status, "shipped"),
        eq(orders.whiteLabel, false),
        or(isNull(designs.id), eq(designs.whiteLabel, false)),
        isNull(orders.archivedAt),
        orderId ? eq(orders.id, orderId) : undefined,
      ),
    )
    .orderBy(desc(orders.deliveredAt));
  if (!facts.length) return [];
  const saved = await db
    .select()
    .from(posts)
    .where(
      inArray(
        posts.orderId,
        facts.map((f) => f.id),
      ),
    );
  const byOrder = new Map<string, Post[]>();
  for (const r of saved) {
    const group = byOrder.get(r.orderId) || [];
    group.push({
      channel: r.channel,
      market: r.market,
      caption: r.caption,
      service: r.service,
      artwork: r.artwork,
      stage: r.stage,
      postedAt: r.postedAt?.toISOString() ?? null,
      revision: r.revision,
    });
    byOrder.set(r.orderId, group);
  }
  return facts.map((f) =>
    assemble(
      jobFromOrder({
        ...f,
        deliveredAt: f.deliveredAt!,
        images: [f.image, f.main, ...(f.options ?? [])].filter((url) => !url || !f.superseded?.includes(url)),
      }),
      byOrder.get(f.id),
    ),
  );
}

export async function storeMarketing(change: Change, user: string): Promise<Result> {
  const { orderId, post: next, permission } = change;
  const [job] = await listMarketing(orderId);
  if (!job) return { error: "This order is no longer eligible." };
  const previous = job.posts[next.channel];
  const error = checkChange(job, previous, next, permission);
  if (error) return { error };
  if (next.artwork && !job.images.includes(next.artwork))
    return { error: "Choose a current approved proof or clear the image." };
  const db = getDb();
  const data = {
    caption: next.caption,
    market: next.market,
    service: next.stage === "posted" ? previous.service : job.service,
    artwork: next.artwork,
    stage: next.stage,
    revision: previous.revision + 1,
    updatedBy: user,
    updatedAt: new Date(),
    postedAt: next.stage === "posted" ? new Date() : null,
  };
  const result =
    previous.revision === 0
      ? await db
          .insert(posts)
          .values({ ...data, orderId, channel: next.channel })
          .onConflictDoNothing()
          .returning({ revision: posts.revision })
      : await db
          .update(posts)
          .set(data)
          .where(
            and(
              eq(posts.orderId, orderId),
              eq(posts.channel, next.channel),
              eq(posts.revision, previous.revision),
            ),
          )
          .returning({ revision: posts.revision });
  if (!result.length) return { error: "Someone else saved this draft. Reload to see their changes." };
  return {
    post: {
      ...next,
      revision: data.revision,
      service: data.service,
      postedAt: data.postedAt?.toISOString() ?? null,
    },
  };
}
