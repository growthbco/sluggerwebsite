import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import sharp from "sharp";
import type { OrderIssuePhoto } from "@/db/order-issues-schema";

// This store is public Blob storage. Only encrypted bytes are published;
// staff must authenticate through the photo route to see the original image.
function photoKey() {
  const secret = process.env.ORDER_ISSUE_PHOTO_KEY?.trim();
  if (!secret) throw new Error("Order issue photo protection is not configured.");
  return createHash("sha256").update(`slugger-order-issue-photos-v1:${secret}`).digest();
}

export function encryptIssuePhoto(bytes: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", photoKey(), iv);
  return Buffer.concat([Buffer.from("OI01"), iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}

export function decryptIssuePhoto(bytes: Buffer): Buffer {
  if (bytes.length < 33 || bytes.subarray(0, 4).toString() !== "OI01") throw new Error("Invalid protected photo.");
  const decipher = createDecipheriv("aes-256-gcm", photoKey(), bytes.subarray(4, 16));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(16, -16)), decipher.final()]);
}

/** Only pass photos created by the current attempt that are known not to be
 * referenced by a saved report. Never clean up after an ambiguous DB write. */
export async function discardUnclaimedIssuePhotos(photos: OrderIssuePhoto[]): Promise<void> {
  if (!photos.length) return;
  try {
    await del(photos.map((photo) => photo.blobUrl));
  } catch {
    // Encrypted orphan cleanup must not hide the original upload/submit error.
    console.error("Order issue photo cleanup pending:", photos.length);
  }
}

export async function storeIssuePhotos(files: File[], submissionId: string): Promise<OrderIssuePhoto[]> {
  const photos: OrderIssuePhoto[] = [];
  // Decode before any upload so a bad last file does not leave a partial set.
  const encoded: Buffer[] = [];
  for (const file of files) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const input = sharp(bytes, { limitInputPixels: 24_000_000, animated: false });
    const metadata = await input.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format ?? "")) throw new Error("Please use JPG, PNG, or WebP photos.");
    encoded.push(await input.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer());
  }
  try {
    for (const bytes of encoded) {
      const id = randomUUID();
      const blob = await put(`order-issues/${submissionId}/${id}.bin`, encryptIssuePhoto(bytes), {
        access: "public", contentType: "application/octet-stream", addRandomSuffix: true,
      });
      photos.push({ id, blobUrl: blob.url, contentType: "image/jpeg" });
    }
  } catch (error) {
    await discardUnclaimedIssuePhotos(photos);
    throw error;
  }
  return photos;
}
