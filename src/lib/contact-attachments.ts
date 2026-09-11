export type ContactAttachment = { name: string; url: string };

export const MAX_CONTACT_ATTACHMENTS = 5;
export const MAX_CONTACT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const CONTACT_ATTACHMENT_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "application/pdf",
];
export const CONTACT_ATTACHMENT_ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.pdf";

const TYPES_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", heic: "image/heic", heif: "image/heif", pdf: "application/pdf",
};

export function contactFileType(file: { name: string; type: string }): string {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return file.type && file.type !== "application/octet-stream" ? file.type : TYPES_BY_EXTENSION[extension] ?? "";
}

export function contactFileError(file: { name: string; type: string; size: number }): string | null {
  if (!file.size) return `${file.name} is empty. Please choose another file.`;
  if (file.size > MAX_CONTACT_ATTACHMENT_BYTES) return `${file.name} is larger than 10 MB.`;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!TYPES_BY_EXTENSION[extension] || !CONTACT_ATTACHMENT_TYPES.includes(contactFileType(file))) {
    return `${file.name}: please choose a JPG, PNG, WebP, GIF, HEIC, HEIF, or PDF file.`;
  }
  return null;
}

export function contactUploadPath(name: string): string {
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  return `contact-attachments/${crypto.randomUUID()}-${safeName}`;
}

export function isContactUploadPath(pathname: string): boolean {
  return /^contact-attachments\/[a-f0-9-]{36}-[a-zA-Z0-9._-]{1,180}\.(jpg|jpeg|png|webp|gif|heic|heif|pdf)$/i.test(pathname);
}

/** Do not silently drop invalid files: the sender must see that their full
 * attachment set could not be accepted. Blob metadata is checked separately. */
export function parseContactAttachments(value: unknown): ContactAttachment[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_CONTACT_ATTACHMENTS) {
    throw new Error(`Please attach up to ${MAX_CONTACT_ATTACHMENTS} files.`);
  }
  const urls = new Set<string>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== "object" || !("name" in item) || !("url" in item)
      || typeof item.name !== "string" || typeof item.url !== "string"
      || !item.name.trim() || item.name.length > 160 || item.url.length > 700) {
      throw new Error("An attachment is invalid. Please remove it and upload it again.");
    }
    let url: URL;
    try { url = new URL(item.url); } catch { throw new Error("An attachment link is invalid. Please upload the file again."); }
    if (url.protocol !== "https:" || !/^[a-z0-9]+\.public\.blob\.vercel-storage\.com$/.test(url.hostname)
      || url.port || url.username || url.password || url.search || url.hash
      || !isContactUploadPath(url.pathname.slice(1)) || urls.has(url.href)) {
      throw new Error("An attachment link is invalid. Please upload the file again.");
    }
    urls.add(url.href);
    return { name: item.name.trim(), url: url.href };
  });
}
