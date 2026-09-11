import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { orderIssueReports } from "@/db/order-issues-schema";
import { requireApiRole } from "@/lib/admin-auth";
import { decryptIssuePhoto } from "@/lib/order-issue-photos";

export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ id: string; photoId: string }> }) {
  const gate = await requireApiRole("customer");
  if (!gate.ok) return new Response("Unauthorized", { status: gate.status });
  const { id, photoId } = await context.params;
  if (![id, photoId].every((value) => z.uuid().safeParse(value).success)) return new Response("Not found", { status: 404 });
  const [issue] = await getDb().select({ photos: orderIssueReports.photos }).from(orderIssueReports).where(eq(orderIssueReports.id, id)).limit(1);
  const photo = issue?.photos.find((candidate) => candidate.id === photoId);
  if (!photo) return new Response("Not found", { status: 404 });
  try {
    const url = new URL(photo.blobUrl);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".public.blob.vercel-storage.com") || !url.pathname.startsWith("/order-issues/")) return new Response("Unavailable", { status: 502 });
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!response.ok) return new Response("Photo unavailable", { status: 502 });
    const bytes = decryptIssuePhoto(Buffer.from(await response.arrayBuffer()));
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": `inline; filename="${photoId}.jpg"` } });
  } catch { return new Response("Photo unavailable", { status: 502 }); }
}
