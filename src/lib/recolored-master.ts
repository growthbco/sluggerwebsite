import { put } from "@vercel/blob";
import { minimumJerseyPixels, separateJersey } from "./jersey-recolor";

/**
 * Only the staff send route calls this. Start from the stored, unframed
 * master, never the customer's proof canvas, stamped preview or an input URL
 * chosen by the browser. Each sent colorway gets its own immutable file.
 */
export async function saveRecoloredMaster(
  reference: string, cleanUrl: string, source: string[], target: string[],
): Promise<string | null> {
  const url = new URL(cleanUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !url.hostname.endsWith(".public.blob.vercel-storage.com") ||
      !(url.pathname.startsWith("/design-studio/") || url.pathname.startsWith("/design-lab/clean/"))) {
    throw new Error("Unrecognized studio master");
  }

  const response = await fetch(cleanUrl, { redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Studio master unavailable");
  const sharp = (await import("sharp")).default;
  // Use the same white backing as watermarkImage before it stamps a preview.
  const { data, info: { width, height } } = await sharp(Buffer.from(await response.arrayBuffer()))
    .flatten({ background: "#fff" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  const { totals, render } = separateJersey(rgba, width, height, source);
  // Re-check each edit against the actual master, even if a stamped preview
  // had enough matching pixels. Partial color changes are not safe to send.
  const minimum = minimumJerseyPixels(width, height);
  if (source.some((hex, i) => hex !== target[i] && totals[i] < minimum)) return null;
  const output = new Uint8ClampedArray(rgba.length);
  render(output, target);
  const recolored = Buffer.from(output.buffer);
  // A guide-only change must never masquerade as a new jersey color.
  if (recolored.equals(data)) return null;
  const png = await sharp(recolored, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const blob = await put(`design-studio/${reference}-recolor-clean.png`, png, {
    access: "public", contentType: "image/png", addRandomSuffix: true,
  });
  return blob.url;
}
