import { sql } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { aiDailyCounters, aiUsageEvents } from "@/db/schema";

export const DESIGN_LAB_DAILY_CAP = Number(process.env.DESIGN_LAB_DAILY_CAP) || 150;

type UsageMetadata = Record<string, string | number | boolean | null>;

export type AiUsageInput = {
  provider: string;
  model: string;
  operation: string;
  quality?: string;
  status?: "success" | "error" | "refused";
  estimatedCostMicros?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  metadata?: UsageMetadata;
};

/** Best-effort telemetry: an unavailable log table must never break the
 * customer action that already completed. */
export async function recordAiUsage(input: AiUsageInput): Promise<void> {
  if (!dbEnabled()) return;
  try {
    await getDb().insert(aiUsageEvents).values({
      provider: input.provider,
      model: input.model,
      operation: input.operation,
      quality: input.quality,
      status: input.status ?? "success",
      estimatedCostMicros: input.estimatedCostMicros,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      totalTokens: input.totalTokens,
      metadata: input.metadata,
    });
  } catch (error) {
    console.error("AI usage log failed:", error);
  }
}

type ImageUsage = {
  input_tokens_details?: { text_tokens?: number; image_tokens?: number };
  output_tokens?: number;
  output_tokens_details?: { image_tokens?: number };
};

export function estimateOpenAiImageCostMicros(
  model: string, size: string, quality: string, usage?: ImageUsage,
): number | null {
  if (model === "gpt-image-2.6-sunburst") {
    // Slugger comparison rates in microdollars per token. Never substitute
    // the legacy per-image estimate if a usage report is incomplete.
    const text = usage?.input_tokens_details?.text_tokens;
    const image = usage?.input_tokens_details?.image_tokens;
    const output = usage?.output_tokens_details?.image_tokens ?? usage?.output_tokens;
    if (text == null || image == null || output == null) return null;
    if (![text, image, output].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
    return 5 * text + 8 * image + 30 * output;
  }
  if (model !== "gpt-image-2" && model !== "gpt-image-2-2026-04-21") return null;
  // GPT Image 2 estimates cover the output image only.
  const square = size === "1024x1024";
  const table = square
    ? { low: 6_000, medium: 53_000, high: 211_000 }
    : { low: 5_000, medium: 41_000, high: 165_000 };
  return table[quality as keyof typeof table] ?? null;
}

/** Reserve one generation atomically. The ON CONFLICT WHERE clause prevents
 * concurrent Vercel instances from incrementing beyond the cap. */
export async function reserveDesignLabGeneration(): Promise<{ used: number; cap: number } | null> {
  if (!dbEnabled()) throw new Error("Database is required for the design-lab spending cap");
  const day = new Date().toISOString().slice(0, 10);
  const scope = "design-lab";
  const id = `${scope}:${day}`;
  const result = await getDb().execute(sql<{ used: number }>`
    insert into ${aiDailyCounters} (id, scope, day, used, updated_at)
    values (${id}, ${scope}, ${day}, 1, now())
    on conflict (id) do update
      set used = ${aiDailyCounters.used} + 1,
          updated_at = now()
      where ${aiDailyCounters.used} < ${DESIGN_LAB_DAILY_CAP}
    returning used
  `);
  const used = Number(result.rows[0]?.used ?? 0);
  return used > 0 ? { used, cap: DESIGN_LAB_DAILY_CAP } : null;
}
