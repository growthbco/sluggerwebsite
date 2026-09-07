/* eslint-disable @typescript-eslint/no-require-imports -- Standalone local-only browser harness. */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.PREVIEW_URL || "http://127.0.0.1:3186";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  try {
    const context = await browser.newContext();
    const errors = [];
    let sent = [], reply = "success";
    await context.route("**/api/**", async route => {
      if (route.request().method() === "GET") return route.continue();
      const path = new URL(route.request().url()).pathname;
      if (!["/api/contact", "/api/design-request/create"].includes(path)) return route.abort();
      sent.push(route.request().postDataJSON());
      if (reply === "network") return route.abort();
      return route.fulfill({ status: reply === "server" ? 500 : 200, contentType: "application/json", body: JSON.stringify(path === "/api/design-request/create" ? { statusUrl: "/design/status/local-test-only" } : { ok: true, emailed: reply === "success", notified: false }) });
    });
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    for (const slug of ["custom-kickball-jerseys", "league-uniform-packages", "jersey-samples"]) {
      for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
        await page.goto("about:blank");
        await page.setViewportSize({ width, height: 844 });
        assert.equal((await page.goto(`${base}/${slug}`, { waitUntil: "domcontentloaded" })).status(), 200);
        await page.evaluate(() => document.fonts.ready);
        await page.locator("main img").evaluateAll(xs => xs.forEach(x => x.loading = "eager"));
        await page.waitForFunction(() => [...document.querySelectorAll("main img")].every(x => x.complete && x.naturalWidth > 0));
        const overflow = await page.evaluate(() => [...document.querySelectorAll("main h1,main h2,main h3,main p,main a,main input,main select,main button")].filter(x => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1 || x.scrollWidth > x.clientWidth + 2);
        }).map(x => x.textContent.slice(0, 60)));
        assert.deepEqual(overflow, [], `${slug} ${width}px overflow`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.locator("h1").count(), 1);
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), `https://sluggerathletics.com/${slug}`);
        if (slug === "custom-kickball-jerseys") {
          assert.equal(await page.getByAltText("Kickmatized custom kickball jersey artwork").count(), 1);
          assert.equal(await page.getByAltText("Big Kick Energy custom kickball jersey mockup").count(), 1);
          assert.equal(await page.locator('main img[src*="crew.jpg"]').count(), 0);
          assert.match(await page.locator('meta[property="og:image"]').getAttribute("content"), /DR-NBK9QV/);
        }
        if (process.env.SCREENSHOT_DIR && [390, 1440].includes(width)) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/${slug}-${width}.png`, fullPage: true });
        console.log(`PASS ${slug}: ${width}px, images, text, controls, canonical`);
      }
    }
    for (const kind of ["league", "sample"]) {
      const slug = kind === "league" ? "league-uniform-packages" : "jersey-samples";
      await page.goto("about:blank");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${base}/${slug}`, { waitUntil: "domcontentloaded" });
      await page.locator(`a[href="#${kind === "league" ? "league-quote" : "sample-request"}"]`).click();
      const form = page.locator("main form");
      const submit = form.locator('button[type="submit"], button:not([type])');
      sent = [];
      await submit.click();
      assert.equal(sent.length, 0, "Required fields block empty submission");
      await page.locator(`#${kind}-name`).fill("Local preview QA");
      await page.locator(`#${kind}-email`).fill("preview@example.invalid");
      await page.locator(`#${kind}-organization`).fill("Test League");
      await page.locator(`#${kind}-destination`).fill("Miami Beach 33139");
      if (kind === "league") {
        await page.locator("#league-sport").fill("Kickball");
        await page.locator("#league-teams").fill("8");
        await page.locator("#league-jerseys").fill("75");
        await page.locator("#league-polos").fill("12");
        await page.locator("#league-hats").fill("12");
      } else {
        await page.locator("#sample-sampleType").selectOption("Custom-color sample");
        await page.locator("#sample-style").fill("V-neck, birdseye");
        await page.locator("#sample-size").fill("Adult Large");
      }
      await page.locator(`#${kind}-notes`).fill("Please reply with confirmed price and timing.");
      for (const failure of ["server", "undelivered", "network"]) {
        reply = failure;
        await submit.click();
        await page.getByRole("alert").waitFor();
        assert.equal(await page.getByRole("heading", { name: "Request received" }).count(), 0);
        assert.equal(await page.locator(`#${kind}-organization`).inputValue(), "Test League");
      }
      reply = "success";
      await submit.click();
      await page.getByRole("heading", { name: "Request received" }).waitFor();
      const payload = sent.at(-1);
      assert.ok(payload.message.includes(`Source: /${slug}`));
      assert.ok(payload.message.includes("Miami Beach 33139"));
      assert.ok(payload.message.includes("confirmed price and timing"));
      assert.ok(payload.message.includes(kind === "league" ? "Estimated jerseys: 75" : "Custom-color sample"));
      console.log(`PASS ${kind}: empty validation, server/network/undelivered recovery, source and structured data, mocked success`);
    }
    await page.goto(`${base}/custom-kickball-jerseys`, { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: "Start My Free Kickball Design →" }).first().click();
    await page.locator("form aside").waitFor();
    assert.equal(await page.locator("#design-sport").inputValue(), "Kickball");
    assert.match(await page.locator("#design-vision").inputValue(), /kickball/);
    assert.equal(await page.getByRole("button", { name: /Jersey \/ Shirt/ }).getAttribute("aria-pressed"), "true");
    await page.locator("#design-team-name").fill("Local QA team");
    await page.locator("#design-contact-name").fill("Local QA");
    await page.locator("#design-contact-email").fill("preview@example.invalid");
    await page.locator("#design-vision").fill("Purple and silver.");
    await page.getByRole("button", { name: /15-24 pieces/ }).click();
    await page.locator("#design-delivery-timing-ack").check();
    await page.getByRole("button", { name: "Submit Design Request" }).click();
    await page.getByRole("heading", { name: "Design request received!" }).waitFor();
    assert.match(sent.at(-1).vision, /Source: \/custom-kickball-jerseys/);
    assert.match(sent.at(-1).vision, /Purple and silver/);
    assert.deepEqual(errors, []);
    console.log("PASS kickball CTA → prefilled editable form → source-preserving mocked submission; no runtime errors or real API writes");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
