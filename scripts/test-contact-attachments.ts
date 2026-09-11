/** Offline integration checks for the real contact/upload routes and delivery
 * helpers. No .env is loaded. Every fetch is mocked; native sockets are blocked
 * as a second guard. Run: npx tsx scripts/test-contact-attachments.ts */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Socket } from "node:net";

type Metadata = { url: string; pathname: string; size: number; contentType: string };
type CapturedRequest = { url: URL; method: string; headers: Headers; body: Record<string, unknown> | null };
const STORE = "contacttest";
const BLOB_API = "https://blob-api.invalid";
const EMAIL_API = "https://api.brevo.com/v3/smtp/email";
const DISCORD_API = "https://discord.invalid/api/webhooks/contact/offline-test";
const UUID = "11111111-1111-4111-8111-111111111111";
const fixture = (name: string, index = 0) => ({
  name,
  url: `https://${STORE}.public.blob.vercel-storage.com/contact-attachments/${UUID}-${index}-proof.${name.split(".").pop()}`,
});
const attachments = [fixture("Front.png"), fixture("Back.jpg", 1), fixture("Roster.pdf", 2), fixture("Phone.heic", 3), fixture('Logo <proof> & "team".webp', 4)];
const base = { name: "  Contact Tester  ", email: " customer@example.invalid ", phone: " 555-0100 ", subject: " Art files ", message: " Please review these files.\nThanks! " };
const requests: CapturedRequest[] = [];
const unexpected: string[] = [];
const metadata = new Map<string, Metadata | null>();
let emailStatus = 201;
let discordStatus = 204;
const savedFetch = globalThis.fetch;
const savedConnect = Object.getOwnPropertyDescriptor(Socket.prototype, "connect")!;
const undici = createRequire(import.meta.url)("undici") as typeof import("undici");
const savedUndiciFetch = Object.getOwnPropertyDescriptor(undici, "fetch")!;
const originalEnv = new Map<string, string | undefined>();
const fakeEnv: Record<string, string> = {
  BLOB_READ_WRITE_TOKEN: `vercel_blob_rw_${STORE}_FAKE_OFFLINE_ONLY`,
  VERCEL_BLOB_API_URL: BLOB_API,
  VERCEL_BLOB_RETRIES: "0",
  BREVO_API_KEY: "OFFLINE_FAKE_BREVO_KEY",
  CONTACT_TO_EMAIL: "contact-inbox@example.invalid",
  ALERT_EMAIL: "alerts@example.invalid",
  EMAIL_FROM: "Contact Tests <sender@example.invalid>",
  DISCORD_CONTACT_WEBHOOK_URL: DISCORD_API,
  NEXT_PUBLIC_SITE_URL: "https://example.invalid",
};

function reset() {
  requests.length = 0;
  metadata.clear();
  emailStatus = 201;
  discordStatus = 204;
  for (const attachment of attachments) {
    const pathname = new URL(attachment.url).pathname.slice(1);
    const type = attachment.url.endsWith(".pdf") ? "application/pdf" : attachment.url.endsWith(".jpg") ? "image/jpeg" : `image/${attachment.url.split(".").pop()}`;
    metadata.set(pathname, { url: attachment.url, pathname, size: 12345, contentType: type });
  }
}

const emails = () => requests.filter((request) => request.url.href === EMAIL_API);
const discord = () => requests.filter((request) => request.url.href === DISCORD_API);
const heads = () => requests.filter((request) => request.url.origin === BLOB_API);
const noNotifications = () => {
  assert.equal(emails().length, 0, "Rejected submissions must not email anyone");
  assert.equal(discord().length, 0, "Rejected submissions must not post to Discord");
};

async function main() {
  for (const [key, value] of Object.entries(fakeEnv)) {
    originalEnv.set(key, process.env[key]);
    process.env[key] = value;
  }
  Object.defineProperty(Socket.prototype, "connect", { ...savedConnect, value() {
    unexpected.push("Native socket connection");
    throw new Error("All native network connections are blocked in this test");
  } });
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const rawBody = await request.text();
    const captured = { url, method: request.method, headers: request.headers, body: rawBody ? JSON.parse(rawBody) as Record<string, unknown> : null };
    requests.push(captured);
    if (url.origin === BLOB_API && request.method === "GET" && url.pathname === "/") {
      const pathname = url.searchParams.get("url");
      assert.ok(pathname && !pathname.startsWith("http"), "Blob metadata must resolve a pathname in our own store");
      assert.ok(request.headers.get("authorization")?.includes(fakeEnv.BLOB_READ_WRITE_TOKEN));
      const file = metadata.get(pathname);
      if (!file) return Response.json({ error: { code: "not_found", message: "Offline fixture not found" } }, { status: 404 });
      return Response.json({ ...file, downloadUrl: file.url, uploadedAt: "2026-09-11T12:00:00.000Z", contentDisposition: "attachment", cacheControl: "public, max-age=3600", etag: "offline" });
    }
    if (url.href === EMAIL_API && request.method === "POST") {
      assert.equal(request.headers.get("api-key"), fakeEnv.BREVO_API_KEY);
      return Response.json({ messageId: "offline-email" }, { status: emailStatus });
    }
    if (url.href === DISCORD_API && request.method === "POST") {
      return discordStatus === 204 ? new Response(null, { status: 204 }) : Response.json({ message: "Mock rejection" }, { status: discordStatus });
    }
    unexpected.push(`${request.method} ${url.href}`);
    throw new Error(`Unmocked request blocked: ${request.method} ${url.origin}`);
  };
  // Blob's Node transport imports undici directly rather than global fetch.
  Object.defineProperty(undici, "fetch", { ...savedUndiciFetch, value: globalThis.fetch });

  try {
    const { POST } = await import("../src/app/api/contact/route");
    const { POST: uploadPost } = await import("../src/app/api/contact/upload/route");
    const helpers = await import("../src/lib/contact-attachments");
    const submit = (body: unknown) => POST(new Request("https://example.invalid/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    const upload = (pathname: string) => uploadPost(new Request("https://example.invalid/api/contact/upload", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "blob.generate-client-token", payload: { pathname, multipart: false, maximumSizeInBytes: 9999999999, allowedContentTypes: ["*"] } }),
    }));

    reset();
    const textOnly = await submit(base);
    assert.equal(textOnly.status, 200);
    assert.deepEqual(await textOnly.json(), { ok: true, emailed: true, notified: true });
    assert.equal(heads().length, 0);
    assert.equal(emails().length, 1);
    assert.equal(discord().length, 1);
    assert.deepEqual(emails()[0].body?.replyTo, { email: "customer@example.invalid" });
    assert.deepEqual(emails()[0].body?.to, [{ email: fakeEnv.CONTACT_TO_EMAIL }]);
    assert.match(String(emails()[0].body?.htmlContent), /Please review these files\.<br>Thanks!/);
    assert.ok(!String(emails()[0].body?.htmlContent).includes("Attachments ("));

    reset();
    const withFiles = await submit({ ...base, attachments });
    assert.equal(withFiles.status, 200, JSON.stringify({ result: await withFiles.clone().json(), requests: requests.map(({ url, method }) => ({ url: url.href, method })), unexpected }));
    assert.deepEqual(await withFiles.json(), { ok: true, emailed: true, notified: true });
    assert.equal(heads().length, 5);
    assert.equal(emails().length, 1);
    assert.equal(discord().length, 1);
    const html = String(emails()[0].body?.htmlContent);
    const discordBody = JSON.stringify(discord()[0].body);
    for (const file of attachments) {
      assert.ok(html.includes(`href="${file.url}"`), `Email lost ${file.name}`);
      assert.ok(discordBody.includes(file.url), `Discord lost ${file.name}`);
    }
    assert.match(html, /Attachments \(5\)/);
    assert.ok(html.includes("Logo &lt;proof&gt; &amp; &quot;team&quot;.webp"), "Attachment names must be HTML escaped");
    const fields = (discord()[0].body as { embeds: { fields: { name: string; value: string }[] }[] }).embeds[0].fields;
    assert.equal(fields.filter((field) => field.name.startsWith("Attachment ")).length, 5);
    assert.equal(fields.find((field) => field.name === "From")?.value, "Contact Tester");
    assert.ok(fields.at(-1)?.value.includes("\\<proof\\>"), "Discord filename markup must be escaped");

    const invalidAttachments: unknown[] = [
      null, "bad", {}, [...attachments, fixture("Sixth.png", 5)], [attachments[0], attachments[0]],
      [{ ...attachments[0], name: "" }], [{ ...attachments[0], name: " ".repeat(5) }],
      [{ ...attachments[0], name: "a".repeat(161) }], [{ ...attachments[0], name: 12 }],
      [{ name: "Missing URL" }], [null],
      ...["http://example.invalid/file.png", "javascript:alert(1)", attachments[0].url.replace("https:", "http:"),
        attachments[0].url.replace(`${STORE}.public`, `${STORE}.private`), attachments[0].url.replace(".png", ".svg"),
        attachments[0].url.replace("contact-attachments/", "other-folder/"), `${attachments[0].url}?download=1`, `${attachments[0].url}#fragment`,
        attachments[0].url.replace("https://", "https://user:secret@"), attachments[0].url.replace(".com/", ".com:8443/"),
      ].map((url) => [{ ...attachments[0], url }]),
    ];
    for (const value of invalidAttachments) {
      reset();
      assert.equal((await submit({ ...base, attachments: value })).status, 400, JSON.stringify(value));
      assert.equal(requests.length, 0, "Syntactically invalid attachments must be rejected before any fetch");
    }

    for (const badFile of [null, { size: 0 }, { size: helpers.MAX_CONTACT_ATTACHMENT_BYTES + 1 }, { contentType: "text/html" }, { contentType: "image/svg+xml" }, { url: attachments[0].url.replace(STORE, "anotherstore") }]) {
      reset();
      const pathname = new URL(attachments[0].url).pathname.slice(1);
      metadata.set(pathname, badFile === null ? null : { ...metadata.get(pathname)!, ...badFile });
      assert.equal((await submit({ ...base, attachments: [attachments[0]] })).status, 400, JSON.stringify(badFile));
      assert.equal(heads().length, 1);
      noNotifications();
    }
    reset();
    const otherStore = { ...attachments[0], url: attachments[0].url.replace(STORE, "foreignstore") };
    assert.equal((await submit({ ...base, attachments: [otherStore] })).status, 400);
    assert.equal(heads().length, 1, "Foreign-store URLs must still resolve metadata against our store");
    noNotifications();

    for (const [emailOk, discordOk] of [[false, false], [true, false], [false, true]]) {
      reset();
      emailStatus = emailOk ? 201 : 400;
      discordStatus = discordOk ? 204 : 400;
      const response = await submit({ ...base, attachments });
      assert.equal(response.status, emailOk || discordOk ? 200 : 502);
      const result = await response.json();
      assert.equal(result.ok, emailOk || discordOk);
      if (result.ok) {
        assert.equal(result.emailed, emailOk);
        assert.equal(result.notified, discordOk);
      }
      assert.equal(heads().length, 5);
      assert.equal(discord().length, 1, "Hard notification failures should not retry");
      assert.ok(emails().some((request) => String(request.body?.htmlContent).includes(attachments[4].url)));
    }

    reset();
    for (const body of [null, {}, { ...base, email: "bad" }, { ...base, message: " " }, { ...base, name: 7 }]) {
      assert.equal((await submit(body)).status, 400);
    }
    assert.equal((await POST(new Request("https://example.invalid/api/contact", { method: "POST", body: "{broken" }))).status, 400);
    assert.equal(requests.length, 0);

    assert.equal(helpers.contactFileError({ name: "photo.HEIC", type: "", size: 10 }), null);
    assert.equal(helpers.contactFileType({ name: "roster.PDF", type: "application/octet-stream" }), "application/pdf");
    assert.equal(helpers.contactFileError({ name: "limit.png", type: "image/png", size: helpers.MAX_CONTACT_ATTACHMENT_BYTES }), null);
    assert.match(helpers.contactFileError({ name: "empty.png", type: "image/png", size: 0 })!, /empty/i);
    assert.match(helpers.contactFileError({ name: "big.png", type: "image/png", size: helpers.MAX_CONTACT_ATTACHMENT_BYTES + 1 })!, /larger than 10 MB/);
    for (const file of [{ name: "code.svg", type: "image/svg+xml" }, { name: "code.exe", type: "image/png" }, { name: "fake.png", type: "text/html" }]) {
      assert.ok(helpers.contactFileError({ ...file, size: 10 }));
    }
    const generatedPath = helpers.contactUploadPath("phone's front (1).png");
    assert.equal(helpers.isContactUploadPath(generatedPath), true);
    const beforeToken = Date.now();
    const tokenResponse = await upload(generatedPath);
    assert.equal(tokenResponse.status, 200);
    const tokenBody = await tokenResponse.json();
    assert.equal(tokenBody.type, "blob.generate-client-token");
    const tokenPrefix = `vercel_blob_client_${STORE}_`;
    assert.ok(tokenBody.clientToken.startsWith(tokenPrefix));
    const signedPayload = Buffer.from(tokenBody.clientToken.slice(tokenPrefix.length), "base64").toString("utf8");
    const tokenPayload = JSON.parse(Buffer.from(signedPayload.slice(signedPayload.indexOf(".") + 1), "base64").toString("utf8"));
    assert.equal(tokenPayload.pathname, generatedPath);
    assert.deepEqual(tokenPayload.allowedContentTypes, helpers.CONTACT_ATTACHMENT_TYPES);
    assert.equal(tokenPayload.maximumSizeInBytes, 10 * 1024 * 1024);
    assert.equal(tokenPayload.addRandomSuffix, true);
    assert.equal(tokenPayload.allowOverwrite, false);
    assert.ok(tokenPayload.validUntil >= beforeToken + 14 * 60 * 1000 && tokenPayload.validUntil <= Date.now() + 15 * 60 * 1000);
    for (const pathname of ["arbitrary.png", `other/${UUID}-photo.png`, `contact-attachments/${UUID}-code.svg`, `contact-attachments/${UUID}-../photo.png`, "contact-attachments/photo.png"]) {
      assert.equal((await upload(pathname)).status, 400, pathname);
    }
    delete process.env.BLOB_READ_WRITE_TOKEN;
    assert.equal((await upload(generatedPath)).status, 503);
    process.env.BLOB_READ_WRITE_TOKEN = fakeEnv.BLOB_READ_WRITE_TOKEN;
    assert.equal(requests.length, 0, "Token creation signs locally; no upload or notification occurs");
    assert.deepEqual(unexpected, [], "No unmocked network was attempted");
    console.log("Passed offline contact checks: text-only and five-file delivery, validation, own-store metadata, notification failures, file helpers, and signed upload constraints. No external requests were made.");
  } finally {
    globalThis.fetch = savedFetch;
    Object.defineProperty(undici, "fetch", savedUndiciFetch);
    Object.defineProperty(Socket.prototype, "connect", savedConnect);
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
