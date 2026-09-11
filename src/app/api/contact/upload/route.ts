import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { CONTACT_ATTACHMENT_TYPES, isContactUploadPath, MAX_CONTACT_ATTACHMENT_BYTES } from "@/lib/contact-attachments";

export const runtime = "nodejs";

// Files go directly to Blob so phone photos do not hit the function body limit.
export async function POST(req: Request): Promise<NextResponse> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "File uploads are temporarily unavailable. Please try again later." }, { status: 503 });
  }
  try {
    const body = await req.json() as HandleUploadBody;
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!isContactUploadPath(pathname)) throw new Error("Please choose an image or PDF using the contact form.");
        return {
          allowedContentTypes: CONTACT_ATTACHMENT_TYPES,
          maximumSizeInBytes: MAX_CONTACT_ATTACHMENT_BYTES,
          addRandomSuffix: true,
          allowOverwrite: false,
          validUntil: Date.now() + 15 * 60 * 1000,
        };
      },
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Could not start the upload. Please choose an image or PDF up to 10 MB and try again." }, { status: 400 });
  }
}
