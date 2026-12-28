"use server";

import { z } from "zod";
import { requireApiRole } from "@/lib/admin-auth";
import type { Change, Result } from "@/lib/marketing";
import { storeMarketing } from "@/lib/marketing-store";

const input = z.object({
  orderId: z.string().uuid(),
  permission: z.boolean(),
  post: z.object({
    channel: z.enum(["facebook", "instagram", "google"]),
    stage: z.enum(["draft", "ready", "posted", "skipped"]),
    caption: z.string().max(5000),
    market: z.string().trim().max(70),
    artwork: z.string().max(2048).nullable(),
    revision: z.number().int().nonnegative(),
    service: z.string().max(100),
    postedAt: z.string().nullable(),
  }),
});

export async function saveMarketingPost(change: Change): Promise<Result> {
  const auth = await requireApiRole("customer");
  if (!auth.ok) return { error: "Sign in as the owner or a staff member to save." };
  const parsed = input.safeParse(change);
  if (!parsed.success) return { error: "Check the draft fields and try again." };
  try {
    return await storeMarketing(parsed.data, auth.session.name);
  } catch {
    return { error: "Could not save. Your edits are still here. Try again." };
  }
}
