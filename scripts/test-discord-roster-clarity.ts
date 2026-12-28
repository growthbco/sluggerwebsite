/** Offline only. Every fetch is intercepted; no database or live credentials. */
import assert from "node:assert/strict";
import { createDesignThread, postAddonToDesignerDiscord, postDesignRequestToDiscord, postDesignThreadUpdate, postTeamOrderPaidToDiscord, postTeamOrderToDiscord } from "../src/lib/discord";
import { designerRosterSections, discordEmbedPages, splitDiscordText, type DiscordEmbed, type DiscordRosterRow } from "../src/lib/discord-roster-format";

type Post = { url: URL; body: { content?: string; allowed_mentions: { parse: string[]; users?: string[] }; thread_name?: string; embeds: DiscordEmbed[] }; attachment?: string; form?: FormData };
const roster: DiscordRosterRow[] = Array.from({ length: 125 }, (_, i) => ({
  name: `Player-${i + 1}-END`, number: `${i + 1}`, quantity: i % 3 + 1,
  sizes: { jersey: i % 2 ? "Small" : "Youth Small", ...(i % 2 ? {} : { shorts: "Medium" }), ...(i % 5 ? {} : { hoodie: "Large" }), fitted_hat: "L/XL" },
  design: `Colorway-${i % 6 + 1}`, notes: `Exact note for row ${i + 1}.`,
}));
roster.push({ name: "", number: "", sizes: { jersey: "Large" }, quantity: 3, notes: "Blank extras remain blank." });
roster.push({ name: "HAT-ONLY-NAME", sizes: { fitted_hat: "S/M" }, quantity: 4 });
const order = { reference: "TO-TEST-CLARITY", teamName: "Test team", contactName: "PRIVATE-CONTACT", contactEmail: "private@example.invalid", items: ["jersey", "shorts", "hoodie", "fitted_hat"], roster, requiresNames: true, namePlacement: "back" };
const proofs = Array.from({ length: 7 }, (_, index) => ({ label: `Colorway-${index + 1}`, image: `https://example.invalid/approved-${index + 1}.png` }));

function textOf(posts: Post[]): string {
  return posts.flatMap((post) => post.body.embeds).map((embed) => [embed.title, embed.description, ...(embed.fields ?? []).map((field) => `${field.name}\n${field.value}`)].filter(Boolean).join("\n")).join("\n");
}

function assertLimits(posts: Post[]) {
  for (const { body } of posts) {
    assert.ok((body.content?.length ?? 0) <= 2000);
    assert.ok((body.thread_name?.length ?? 0) <= 100);
    assert.ok(body.embeds.length <= 10);
    let total = 0;
    for (const embed of body.embeds) {
      assert.ok(embed.title.length <= 256);
      assert.ok((embed.description?.length ?? 0) <= 4096);
      assert.ok((embed.fields?.length ?? 0) <= 25);
      total += embed.title.length + (embed.description?.length ?? 0);
      for (const field of embed.fields ?? []) {
        assert.ok(field.name.length <= 256);
        assert.ok(field.value.length <= 1024);
        total += field.name.length + field.value.length;
      }
    }
    assert.ok(total <= 6000, `Embed text total ${total} must fit Discord`);
  }
}

function assertSinglePing(posts: Post[]) {
  assert.equal(posts.filter(({ body }) => body.allowed_mentions.parse.length || body.allowed_mentions.users?.length).length, 1);
  for (const { body } of posts.slice(1)) {
    assert.deepEqual(body.allowed_mentions, { parse: [] });
    assert.equal(body.content, undefined);
    assert.equal(body.thread_name, undefined);
  }
}

const projection = designerRosterSections(order);
assert.deepEqual(projection.sections.map((section) => section.key), ["jersey", "shorts", "hoodie"]);
for (const section of projection.sections) {
  const selectedRows = roster.filter((row) => row.sizes?.[section.key]);
  assert.equal(section.total, selectedRows.reduce((sum, row) => sum + row.quantity!, 0));
  assert.equal(section.rows.length, selectedRows.length);
  assert.equal(section.sizes.reduce((sum, size) => sum + size.quantity, 0), section.total);
}
assert.deepEqual(projection.separatelyHandled, ["Fitted Hat"]);
const cheer = designerRosterSections({ items: ["cheer_uniform"], roster: [{ sizes: { cheer_uniform__top: "8", cheer_uniform__bottom: "10" }, quantity: 2 }] });
assert.deepEqual(cheer.sections.map(({ label, total }) => [label, total]), [["Cheer Uniform (Set) Top", 2], ["Cheer Uniform (Set) Skirt", 2]]);
assert.equal(designerRosterSections({ items: ["shorts"], roster: [{ size: "L", quantity: 2 }] }).sections[0].total, 2);
assert.equal(designerRosterSections({ items: ["jersey", "shorts"], roster: [{ size: "L", sizes: { shorts: "M" } }] }).sections.length, 1, "A legacy size must not invent an extra jersey alongside explicit shorts");
const unicode = "🧢\nExact Unicode note with whitespace  ".repeat(300);
assert.equal(splitDiscordText(unicode, 1024).join(""), unicode);
for (const chunk of splitDiscordText(unicode, 1024)) assert.ok(chunk.isWellFormed());
const oversizedFields = Array.from({ length: 33 }, (_, i) => ({ name: `Field ${i}`, value: unicode }));
const paginated = discordEmbedPages({ title: "Limits", description: unicode, fields: oversizedFields });
assert.equal(paginated.flatMap((embed) => embed.fields ?? []).map((field) => field.value).join(""), unicode.repeat(33));
assertLimits(paginated.map((embed) => ({ url: new URL("https://example.invalid"), body: { embeds: [embed], allowed_mentions: { parse: [] } } })));

async function run() {
  const originalFetch = globalThis.fetch;
  const keys = ["DISCORD_DESIGN_REQUESTS_WEBHOOK_URL", "DISCORD_DESIGN_REQUESTS_FORUM", "DISCORD_DESIGNER_USER_ID", "DATABASE_URL", "BREVO_API_KEY"];
  const oldEnv = keys.map((key) => [key, process.env[key]] as const);
  const posts: Post[] = [];
  let failAt = -1;
  let omitThreadId = false;
  let retryAttachment = false;
  process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL = "https://example.invalid/test-webhook?existing=keep";
  process.env.DISCORD_DESIGN_REQUESTS_FORUM = "true";
  process.env.DISCORD_DESIGNER_USER_ID = "111111111111111111";
  delete process.env.DATABASE_URL;
  delete process.env.BREVO_API_KEY;
  globalThis.fetch = (async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://example.invalid", "No real Discord, email, or database request is allowed");
    assert.equal(init?.method, "POST");
    const form = init?.body instanceof FormData ? init.body : undefined;
    const body = JSON.parse(form ? String(form.get("payload_json")) : String(init?.body));
    const attachment = form ? await (form.get("files[0]") as Blob).text() : undefined;
    posts.push({ url, body, attachment, form });
    if (posts.length === failAt) return new Response("test-only hard failure", { status: 400 });
    if (retryAttachment && posts.length === 1) return new Response("retry", { status: 429, headers: { "retry-after": "0.001" } });
    return url.searchParams.has("wait") ? Response.json(omitThreadId ? {} : { channel_id: "created-test-thread" }) : new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    for (const rush of [true, false]) {
      const result = await postDesignRequestToDiscord({ reference: "DR-TEST", teamName: "Owls", neededBy: "2027-01-01", rush });
      assert.equal(result.threadId, "created-test-thread");
      assert.equal(posts[0].body.thread_name, `${rush ? "🟡 PENDING REVIEW" : "🟢 STANDARD"} — Owls (DR-TEST)`);
      assert.deepEqual(posts[0].body.allowed_mentions, { parse: [] });
      assert.doesNotMatch(JSON.stringify(posts[0].body), /@here|🚨 RUSH/);
      assert.match(textOf(posts), /Mockup due: Unassigned\nPrint files due: Unassigned/);
      assert.match(textOf(posts), /Jan 1, 2027/);
      if (rush) assert.match(textOf(posts), /Continue artwork in the normal queue/);
      posts.length = 0;
    }
    const designerSchedule = { priority: "priority", mockupDue: "2027-01-01", printFilesDue: "2027-01-03" } as const;
    const deadlines = /Mockup due: Jan 1, 2027\nPrint files due: Jan 3, 2027/;
    await createDesignThread({ title: "Owls (TO-TEST)", designerSchedule });
    assert.equal(posts[0].body.thread_name, "🔴 PRIORITY — Owls (TO-TEST)");
    assert.match(textOf(posts), deadlines);
    posts.length = 0;
    const original = structuredClone(order);
    assert.equal(await postTeamOrderToDiscord({ ...order, designerSchedule, designProofs: proofs }, { designThreadId: "existing-thread" }), true);
    assertLimits(posts);
    assertSinglePing(posts);
    assert.ok(posts.length > 10);
    assert.ok(posts.every((post) => post.url.searchParams.get("thread_id") === "existing-thread" && post.url.searchParams.get("existing") === "keep"));
    const initialText = textOf(posts);
    assert.match(initialText, deadlines);
    assert.match(initialText, /🔴 PRIORITY/);
    assert.doesNotMatch(initialText, /PRIVATE-CONTACT|private@example|HAT-ONLY-NAME/);
    assert.match(initialText, /Fitted Hat: handled separately/);
    assert.match(initialText, /Name: \[blank — do not print\] · Number: \[blank — do not print\].*Quantity: ×3/);
    for (const row of roster.slice(0, 125)) {
      const number = Number(row.number);
      const wantedOccurrences = 1 + ((number - 1) % 2 === 0 ? 1 : 0) + ((number - 1) % 5 === 0 ? 1 : 0);
      assert.equal(initialText.split(row.name!).length - 1, wantedOccurrences, `${row.name} appears once for every selected garment`);
      assert.equal(initialText.split(row.notes!).length - 1, wantedOccurrences);
    }
    const postedProofs = posts.filter((post) => post.body.embeds[0].image);
    assert.deepEqual(postedProofs.map((post) => post.body.embeds[0].image?.url), proofs.map((proof) => proof.image));
    assert.ok(postedProofs.every((post, index) => post.body.embeds[0].title === `✅ Approved proof ${index + 1}/7`));
    for (const section of projection.sections) assert.match(initialText, new RegExp(`${section.total} pieces across ${section.rows.length} roster rows`));
    assert.deepEqual(order, original);

    posts.length = 0;
    const longNote = `NOTE-START-${unicode}-NOTE-END`;
    assert.equal(await postTeamOrderPaidToDiscord({
      reference: order.reference, teamName: order.teamName, stage: "full", totalCents: 12345, designThreadId: "existing-thread",
      details: unicode, designerSchedule,
      finalRoster: { ...order, roster: [{ name: "PRIVATE-ROSTER-NAME", number: "7", size: "L", notes: longNote }], namePlacement: "none", designProofs: proofs },
    }), true);
    assertLimits(posts);
    assertSinglePing(posts);
    const paid = textOf(posts);
    assert.match(paid, deadlines);
    assert.match(paid, /Full payment received: \*\*\$123\.45/);
    assert.doesNotMatch(paid, /Balance received|Clear to START|Clear to ship|PRIVATE-ROSTER-NAME/);
    assert.match(paid, /approved proof, current print-file QA/);
    assert.equal(posts.flatMap((post) => post.body.embeds).flatMap((embed) => embed.fields ?? []).filter((field) => field.name.startsWith("Payment details")).map((field) => field.value).join(""), unicode);
    const rowDescription = posts.flatMap((post) => post.body.embeds).filter((embed) => embed.title.includes("roster —")).map((embed) => embed.description!.replace(/^⚠️ Row \d+, part \d+\/\d+ — read every part together\.\n/, "")).join("");
    assert.ok(rowDescription.includes(longNote), "The complete long note survives chunking without added or missing characters");

    posts.length = 0;
    assert.equal(await postTeamOrderToDiscord({ ...order, designProofs: [], designImages: ["https://example.invalid/unapproved-draft.png"] }, { designThreadId: "existing-thread" }), true);
    assert.match(textOf(posts), /No approved proof was supplied/);
    assert.ok(posts.every((post) => !post.body.embeds[0].image));

    posts.length = 0;
    const addonRows = Array.from({ length: 130 }, (_, index) => ({ key: index % 2 ? "shorts" : "jersey", label: index % 2 ? "Shorts" : "Custom shirt", size: "L", name: `Addon-${index}-END`, number: String(index), quantity: 2, design: `Approved-${index}`, notes: `Addon-note-${index}-END` }));
    assert.equal(await postAddonToDesignerDiscord({ reference: order.reference, teamName: order.teamName, designThreadId: "existing-thread", namePlacement: "back", rows: [...addonRows, { key: "fitted_hat", label: "Fitted Hat", size: "S/M", name: "HAT-ADDON-NAME", number: "", quantity: 3, design: "Hat", notes: "Hat note" }] }), true);
    assertLimits(posts);
    assertSinglePing(posts);
    const addonText = textOf(posts);
    assert.doesNotMatch(addonText, /HAT-ADDON-NAME/);
    for (const row of addonRows) {
      assert.equal(addonText.split(row.name).length - 1, 1);
      assert.ok(addonText.includes(row.design));
      assert.ok(addonText.includes(row.notes));
    }
    assert.equal(addonText.split("130 pieces across 65 roster rows").length - 1, 2);

    posts.length = 0;
    assert.equal(await postAddonToDesignerDiscord({ reference: order.reference, teamName: order.teamName, designThreadId: "existing-thread", rows: addonRows, notify: false }), true);
    assert.ok(posts.every((post) => post.body.allowed_mentions.parse.length === 0 && !post.body.allowed_mentions.users?.length), "An add-on following its payment ping remains quiet");

    posts.length = 0;
    assert.equal(await postAddonToDesignerDiscord({ reference: order.reference, teamName: order.teamName, designThreadId: "existing-thread", rows: [{ key: "beanie", label: "Beanie", size: "One Size", quantity: 3 }] }), true);
    assert.equal(posts.length, 1);
    assert.deepEqual(posts[0].body.allowed_mentions, { parse: [] });
    assert.match(textOf(posts), /Beanie: handled separately/);

    posts.length = 0;
    assert.equal(await postTeamOrderPaidToDiscord({ reference: order.reference, teamName: order.teamName, totalCents: 50, stage: "deposit", delivery: { localPickup: false, shippingAddress: { name: "PRIVATE-RECIPIENT", line1: "PRIVATE-DESTINATION", city: "City", state: "FL", postalCode: "12345", country: "US", confirmationSource: "stripe_checkout_shipping", checkoutSessionId: "cs-test" } }, finalRoster: order }), true);
    assertSinglePing(posts);
    assert.equal(posts.filter((post) => post.body.thread_name).length, 1);
    assert.ok(posts.slice(1).every((post) => post.url.searchParams.get("thread_id") === "created-test-thread"));
    assert.doesNotMatch(textOf(posts), /PRIVATE-DESTINATION|PRIVATE-RECIPIENT|Clear to/);

    posts.length = 0;
    omitThreadId = true;
    assert.equal(await postTeamOrderToDiscord(order), false);
    assert.equal(posts.length, 1, "A missing fallback thread id never creates a fresh thread for each page");
    omitThreadId = false;

    posts.length = 0;
    failAt = 3;
    assert.equal(await postTeamOrderToDiscord(order, { designThreadId: "existing-thread" }), false);
    assert.equal(posts.length, 3, "A failed follow-on returns false and stops the sequence");
    failAt = -1;

    posts.length = 0;
    assert.equal(await postDesignThreadUpdate({ threadId: "existing-thread", title: "Bulk roster correction", description: "Every player and change is in the attached report.", mention: true, attachment: { filename: "roster-corrections.txt", content: unicode } }), true);
    assert.equal(posts.length, 1, "Bulk corrections remain a single Discord message");
    assert.equal(posts[0].attachment, unicode);
    assertSinglePing(posts);

    posts.length = 0;
    assert.equal(await postDesignThreadUpdate({ threadId: "existing-thread", title: "Large update", fields: oversizedFields, mention: true }), true);
    assert.equal(posts.length, 1);
    assert.ok(posts[0].attachment?.includes(`Field 32\n${unicode}`));
    assertLimits(posts);

    posts.length = 0;
    retryAttachment = true;
    assert.equal(await postDesignThreadUpdate({ threadId: "existing-thread", title: "Retry upload", attachment: { filename: "report.txt", content: unicode } }), true);
    assert.equal(posts.length, 2);
    assert.notEqual(posts[0].form, posts[1].form);
    assert.equal(posts[1].attachment, unicode);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of oldEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

run().then(() => console.log("PASS: complete per-piece Discord rosters, totals, all proofs, blank extras, single pings, safe fallback, neutral payments, multipart reports/retries, and delivery failures.")).catch((error) => { console.error(error); process.exitCode = 1; });
