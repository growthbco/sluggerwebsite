import { generateJerseyImage, type ImagePart, type GenResult } from "@/lib/jersey-image";
import { JERSEY_BRANDING, productAspect, type ProductType } from "@/lib/product-mockups";

export const STUDIO_BRAND_ASSETS = [
  "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/branding/sa-size-tag-strip-2F0JyKbHLiQ9CIDTH1Jtc2bZxm44IT.png",
  "https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/branding/sa-script-logo-vSeKOsS5bPnSqEk6n0QFFBuPAjLFqQ.png",
] as const;

/** Shared by public and staff studios, for new designs AND refinements.
 * Never quietly substitute invented branding when the official files fail. */
export async function generateStudioImage(parts: ImagePart[], product: ProductType, operation: string): Promise<GenResult> {
  const brandedParts = [...parts];
  if (product === "jersey") {
    try {
      const assets = await Promise.all(STUDIO_BRAND_ASSETS.map(async (url) => {
        const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Brand asset unavailable");
        const buffer = Buffer.from(await response.arrayBuffer());
        if (!buffer.length) throw new Error("Empty brand asset");
        return { inline_data: { mime_type: "image/png", data: buffer.toString("base64") } };
      }));
      brandedParts.push({ text: JERSEY_BRANDING + " OFFICIAL BRAND REFERENCES: the next image is the real size/jock-tag strip; the following image is the real SA script. Reproduce their artwork faithfully, not invented lettering. These are manufacturer marks, not customer team logos. On edits, preserve the design except for the requested change and correcting these official marks. The SA mark may be recolored to match the jersey palette; retain its exact shape." }, ...assets);
    } catch {
      return { error: "Official Slugger branding could not be loaded. Please retry; no image was generated.", status: 503 };
    }
  }
  // Match the Sunburst High comparison with default complexity. Catalog
  // renders and production asset sheets keep their separate settings.
  return generateJerseyImage(brandedParts, productAspect(product), {
    model: "gpt-image-2.6-sunburst",
    quality: "high",
    operation,
  });
}
