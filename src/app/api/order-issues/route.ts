import { dbEnabled } from "@/db";
import { IssueInputError, submitOrderIssue } from "@/lib/order-issues";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_BODY = 3_500_000;

export async function POST(request: Request) {
  if (!dbEnabled()) return Response.json({ error: "Order issue review is temporarily unavailable. Please contact the shop." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Please submit the form from this website." }, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return Response.json({ error: "Use the order issue form to submit your report." }, { status: 400 });
  if (Number(request.headers.get("content-length")) > MAX_BODY) return Response.json({ error: "Please reduce the photo sizes and try again." }, { status: 413 });
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new IssueInputError("The form was empty.");
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_BODY) { await reader.cancel(); throw new IssueInputError("Please reduce the photo sizes and try again.", 413); }
      chunks.push(part.value);
    }
    let form: FormData;
    try {
      form = await new Response(Buffer.concat(chunks), { headers: { "content-type": request.headers.get("content-type")! } }).formData();
    } catch {
      throw new IssueInputError("The photo upload could not be read. Please attach the photos again.");
    }
    if (form.get("website")) throw new IssueInputError("Unable to submit this report.");
    const text = form.get("details");
    if (typeof text !== "string" || text.length > 80000) throw new IssueInputError("The report details are missing or too long.");
    let details;
    try { details = JSON.parse(text); } catch { throw new IssueInputError("The report details could not be read."); }
    const photos = form.getAll("photos");
    if (photos.some((photo) => !(photo instanceof File))) throw new IssueInputError("Please attach photos using the form.");
    const source = request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    return Response.json(await submitOrderIssue(details, photos as File[], source), { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof IssueInputError) return Response.json({ error: error.message }, { status: error.status });
    console.error("Order issue submission failed:", error instanceof Error ? error.name : "unknown error");
    return Response.json({ error: "We couldn't save your report. Please try again or contact the shop." }, { status: 500 });
  }
}
