// Offline browser regression test. From the project root with Playwright + Chromium available:
// node --require tsx/cjs scripts/test-admin-queues.cjs
// Set QUEUE_SCREENSHOTS to an output directory to capture the synthetic examples.
// Set QUEUE_WEBKIT=1 to test with Playwright WebKit instead.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { PGlite } = require("@electric-sql/pglite");
const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
const { drizzle } = require("drizzle-orm/pglite");
const schema = require("../src/db/schema");
const { chromium, webkit } = require("playwright");
const { build } = require("esbuild");
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");

const output = process.env.QUEUE_SCREENSHOTS;
const useWebKit = process.env.QUEUE_WEBKIT === "1";
const names = ["Harbor Falcons", "Gulf City Stars", "Forest United", "Silver Eagles", "North Bay Comets", "Sunrise Wolves"];
const to = {name: "Test Coach", street1: "21 Sample Road", city: "Atlanta", state: "GA", zip: "30301"};
const logo = fs.readFileSync("public/slugger-logo.png");
const origin = "https://queue.invalid";
let role = "owner";
let lookups = 0;

function mock(name, exports) {
  const file = require.resolve(name);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function fixtures(pg) {
  const db = drizzle(pg);
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(ddl);
  await pg.exec(fs.readFileSync("scripts/migrations/2026-12-24-designer-schedules.sql", "utf8"));
  mock("../src/db", { getDb: () => db, dbEnabled: () => true });
  const auth = require("../src/lib/admin-auth");
  const session = () => ({ role, name: "Test User" });
  mock("../src/lib/admin-auth", {
    ...auth, adminEnabled: () => true, getAdminSession: session,
    requireApiRole: async area => auth.canAccessApi(role, area)
      ? { ok: true, session: session() } : { ok: false, status: 403 },
  });
  mock("../src/lib/shippo", { getLiveTracking: async () => { lookups++; return { status: "In transit" }; } });
  require.extensions[".css"] = () => {};
  global.fetch = async () => { throw new Error("Server network request in offline test"); };

  await db.insert(schema.adminUsers).values({ name: "Test User", role, passwordHash: "unused" });
  const day = n => new Date(Date.now() + n * 86400000);
  const examples = Array.from({length: 43}, (_, i) => ({
    teamName: names[i] ?? (i === 42 ? "Archived Arrows" : "Riverside " + i),
    contactName: "Test Coach " + i,
    contactEmail: "coach" + i + "@example.invalid",
    contactPhone: "+140455501" + String(i).padStart(2, "0"), sport: "baseball",
    updatedAt: new Date(Date.now() - i * 3600000),
    archivedAt: i === 42 ? day(-2) : null,
  }));
  const designs = await db.insert(schema.designRequests).values(examples.map((item, i) => ({
    ...item, reference: "DR-" + (1000 + i),
    discordThreadId: i === 0 ? "111111111111111111" : null, rush: i === 0,
    status: ["changes_requested", "proof_sent", "approved", "in_design", "ordered", "submitted", "ordered"][i]
      ?? (i <= 10 ? "proof_sent" : "submitted"),
    estimatedPieces: "18", statusToken: "test-" + i, vision: "Gold and navy with silver trim.",
    proofLabels: { [origin + "/proof.png"]: "Navy and gold", [origin + "/previous.png"]: "Old artwork" },
    supersededProofUrls: i === 0 ? [origin + "/previous.png"] : [],
    productTypes: ["jersey"], jerseyStyle: "Full Button", neededBy: day(21 + i),
    messages: i === 0 ? [{ at: day(-1).toISOString(), from: "client", name: item.contactName, text: "Please change the trim to gold." }] : [],
    proofImages: i < 3 ? [origin + "/proof.png"] : [],
    proofReviewUrls: i < 3 ? [origin + "/proof.png"] : [],
    proofSentAt: i >= 7 && i <= 10 ? day(-16) : i < 3 ? day(-2) : null,
    followUpsSent: i >= 7 && i <= 10 ? 3 : 0,
    lastFollowUpAt: i >= 7 && i <= 10 ? day(-5) : null,
    followUpSnoozedUntil: i === 10 ? day(1) : null,
    followedUpAt: i === 7 || i === 8 ? day(-1) : null,
    approvedDesignUrl: i === 2 ? origin + "/proof.png" : null,
  }))).returning();
  const orders = await db.insert(schema.teamOrders).values(examples.map((item, i) => ({
    ...item, reference: "TO-" + (2000 + i), manageToken: "test-order-" + i,
    discordThreadId: i === 0 ? "222222222222222222" : null,
    status: ["in_production", "paid", "shipped", "paid", "collecting", "quoted", "draft"][i] ?? "submitted",
    items: ["jersey"], jerseyStyle: "Standard Crew Neck", jerseyMaterial: "mesh",
    designRequestId: i === 4 || i === 6 ? designs[i].id : null, requestedInHandAt: day(14 + i),
    submittedAt: i !== 4 && i !== 6 ? day(-5) : null, localPickup: i === 3,
    shippingAddress: i === 3 ? null : {
      name: to.name, line1: to.street1, city: to.city, state: to.state, postalCode: to.zip, country: "US",
      confirmationSource: "stripe_checkout_shipping", checkoutSessionId: "cs_test_123",
    },
    quotedTotalCents: i < 4 ? 54000 : null, depositPaidAt: i === 0 ? day(-4) : null,
    depositCents: i === 0 ? 27000 : null, balanceInvoiceUrl: i === 0 ? origin + "/balance" : null,
    invoicePaidAt: i > 0 && i < 4 ? day(-2) : null,
    shippedAt: i === 2 ? day(-1) : null, trackingNumber: i === 2 ? "9400111111111111111111" : null,
    labelUrl: i === 2 ? origin + "/label.pdf" : null,
    inboundCarrier: i === 0 ? "ups" : null, inboundTrackingNumber: i === 0 ? "1Z0000000000000000" : null,
  }))).returning();
  const { designerSchedules } = require("../src/db/designer-schedule-schema");
  await db.insert(designerSchedules).values({
    projectKey: "design:" + designs[4].id, priority: "rush", updatedBy: "Test User",
    mockupDue: "2027-02-05", printFilesDue: "2027-02-08",
  });
  await db.insert(schema.teamOrderRoster).values(orders.filter((_, i) => i !== 6).map(o => ({
    teamOrderId: o.id, sizes: {jersey: "M"}, size: "M", quantity: 18,
  })));
  await db.insert(schema.smsMessages).values({ phone: examples[0].contactPhone, direction: "in", body: "Is my order ready?" });
  await db.insert(schema.smsMessages).values({ phone: examples[7].contactPhone, direction: "in", body: "I have feedback." });
  await db.insert(schema.crmActivity).values({
    email: examples[8].contactEmail, actor: "Gmail", action: "Outside proof reply",
    detail: { designRequestId: designs[8].id }, createdAt: day(-1.5),
  });
  await db.insert(schema.crmActivity).values({
    email: orders[0].contactEmail, actor: "Test User", action: "Invoice email accepted",
    detail: { teamOrderId: orders[0].id, stage: "balance" },
  });
  return { designs, orders };
}

// Pass the real server page's rendered data to its client components. Only replace
// the Next navigation boundary and APIs. No application DB, login, or server runs.
function serialize(tree) {
  const imports = new Map();
  const json = JSON.stringify(tree, function (key, value) {
    if (this[key] instanceof Date) return { $date: value };
    if (!React.isValidElement(value)) return value;
    const { type, props } = value;
    let tag = type;
    if (type === React.Fragment) tag = null;
    else if (type === require("next/link")) tag = "a";
    else if (typeof type !== "string") {
      for (const [file, mod] of Object.entries(require.cache)) {
        if (!file.includes("/src/components/")) continue;
        const name = Object.keys(mod.exports).find(k => mod.exports[k] === type);
        if (!name) continue;
        tag = name;
        imports.set(name, file);
        break;
      }
      assert.equal(typeof tag, "string", "Unknown component " + type.name);
    }
    return { $element: [tag, value.key, props] };
  });
  const components = Array.from(imports, ([name, file]) => name + ":require(" + JSON.stringify(file) + ")." + name);
  return { json, components };
}

async function bundle(tree) {
  const { json, components } = serialize(tree);
  const stubs = {
    "next/navigation": "export const useRouter=()=>({refresh(){}}), usePathname=()=>location.pathname, useSearchParams=()=>new URLSearchParams(location.search)",
    "next/link": "export default 'a'",
    "next/image": "export default 'img'",
    "@/components/admin-mail-alert": "export const AdminMailAlert=()=>null",
    "@twilio/voice-sdk": "export class Device { constructor() { throw Error('Voice disabled in offline tests') } }",
    "./design-queue-details": "export const getDesignQueueDetails=async id=>window.details[id]",
  };
  const result = await build({
    write: false, bundle: true, outdir: "offline", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {Workspace} from "./src/components/workspace";
      import {AdminSidebar} from "./src/components/admin-sidebar";
      import {AdminDialer} from "./src/components/admin-dialer";
      const components={${components.join(",")}};
      const tree=JSON.parse(window.tree, (_, value) => {
        if (value?.$date) return new Date(value.$date);
        if (!value?.$element) return value;
        const [tag,key,props]=value.$element;
        return React.createElement(tag ? components[tag] || tag : React.Fragment, {...props,key});
      });
      createRoot(document.querySelector("main")).render(<Workspace admin initialDark={false}>
        <AdminSidebar role={window.role} userName="Test User"/>
        <div className="crm-main flex-1 min-w-0 pb-24">{tree}</div>
        {window.role !== "designer" && <AdminDialer/>}
      </Workspace>);
    ` },
    plugins: [{name: "offline-next", setup(builder) {
      builder.onResolve({filter: /.*/}, ({path}) => Object.hasOwn(stubs, path) ? {path, namespace: "offline"} : undefined);
      builder.onLoad({filter: /.*/, namespace: "offline"}, ({path}) => ({ contents: stubs[path] }));
    }}],
  });
  return { tree: json, js: result.outputFiles.find(f => f.path.endsWith(".js")).text,
    css: result.outputFiles.find(f => f.path.endsWith(".css")).text };
}

async function preview(browser, css, route, details, test, touch = false) {
  const Page = require("../src/app/admin/" + route + "/page").default;
  const payload = await bundle(await Page({ searchParams: Promise.resolve({}) }));
  if (role === "designer") assert.doesNotMatch(payload.tree, /Test Coach|@example.invalid|customerToken|statusToken/);
  // WebKit rejects navigation even to intercepted URLs in offline mode.
  // All requests are fulfilled locally or blocked by the catch-all below.
  const page = await browser.newPage({ offline: !useWebKit, serviceWorkers: "block", hasTouch: touch, isMobile: touch,
    viewport: touch ? {width: 382, height: 580} : {width: 1440, height: 940} });
  page.setDefaultTimeout(5000);
  const issues = [];
  page.on("pageerror", error => issues.push(error.message));
  await page.route("**/*", request => {
    const url = new URL(request.request().url());
    if (url.origin === origin) {
      if (url.pathname === "/api/admin/voice/token") return request.fulfill({status:503, json:{error:"Unavailable in preview"}});
      if (url.pathname === "/admin/" + route) return request.fulfill({ contentType: "text/html",
        body: '<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main>' });
      if (url.pathname === "/api/admin/team-order/inbound-status") {
        return request.fulfill({ json: { number: "1Z0000000000000000", carrier: "ups", scan: { status: "In transit" } } });
      }
      if (url.pathname === "/api/admin/team-order/invoice" && request.request().postDataJSON()?.preview) {
        return request.fulfill({ json: { review: {
          stage: "balance", existingBalance: true, recipient: "coach0@example.invalid",
          dueCents: 27000, shippingCents: 0, taxCents: 0, creditCents: 0,
          destination: {complete: true, address: "21 Sample Road, Atlanta, GA", location: "outside"},
          profit: { warnings: [], lines: [], goodsCents: 54000, costCents: null, marginCents: null, marginPct: null },
        } } });
      }
      if (url.pathname === "/api/admin/label" && ["details", "quote"].includes(request.request().postDataJSON()?.action)) {
        return request.fulfill({ json: { to, protection: {selected: false}, rates: [
          {rateId: "test-rate", provider: "UPS", service: "Ground", estimatedDays: 3, costCents: 1280, insuranceCostCents: 0},
        ] } });
      }
      if (["/slugger-logo.png", "/proof.png", "/previous.png"].includes(url.pathname)) return request.fulfill({
        contentType: "image/png", body: logo,
      });
    }
    issues.push("Unexpected request " + url.pathname);
    return request.abort();
  });
  try {
    await page.goto(origin + "/admin/" + route);
    await page.addStyleTag({ content: ":root{--font-geist-sans:system-ui;}" + css + payload.css });
    await page.evaluate(data => Object.assign(window, data), { tree: payload.tree, role, details });
    await page.addScriptTag({ content: payload.js });
    await page.locator(".crm-main").waitFor();
    const nav = page.getByRole("navigation", {name: "Order and design queues"});
    assert.equal(await nav.locator('[aria-current="page"]').getAttribute("href"), "/admin/" + route);
    await test(page);
    assert.deepEqual(issues, []);
    console.log("Passed", route, role, touch ? "Duo viewports" : "");
  } catch (error) {
    console.error(route, role, issues, (await page.locator(".crm-main").innerText({timeout:500}).catch(()=>"")).slice(-1000));
    throw error;
  } finally {
    await page.close();
  }
}

async function layout(page, label) {
  await page.evaluate(() => document.fonts.ready);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(width <= page.viewportSize().width, label + " overflowed to " + width);
  if (label.endsWith("-mobile-detail")) {
    await page.waitForFunction(() => document.querySelector(".sq-split aside") === document.activeElement);
    const bar = await page.locator(".crm-page-bar").boundingBox();
    const back = await button(page, /Back to/).boundingBox();
    assert.ok(back.y >= bar.y + bar.height, label + " Back button under sticky header");
  }
  if (output) await page.screenshot({path: path.join(output, label + ".png")});
  if (label.endsWith("-mobile")) {
    for (const w of [320, 768, 1024]) {
      await page.setViewportSize({width:w, height:844});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + " overflow at " + w);
    }
    await page.setViewportSize({width:390,height:844});
  }
}

const button = (page, name) => page.getByRole("button", {name, exact: typeof name === "string"});
const click = (page, name) => button(page, name).click();
const designRow = (page, name) => page.locator("button[data-request]").filter({ hasText: name });
const selectDesign = (page, name) => designRow(page, name).click();

// Safari toolbar expanded / collapsed, in CSS pixels. Playwright emulates the
// dimensions and touch input, not the iOS browser. https://webkit.org/blog/18486/
const duo = [
  [382, 580, 618], [594, 368, 406], [669, 867, 902], [951, 585, 620], [385, 571, 609],
];

async function resizeDuo(page, width, height) {
  await page.setViewportSize({width, height});
  await page.waitForFunction(w => document.documentElement.clientWidth === w, width);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Unexpected horizontal page scroll at " + width + "×" + height);
  assert.deepEqual(await page.getByRole("dialog").evaluateAll(dialogs => dialogs.filter(
    el => el.scrollWidth > el.clientWidth || el.getBoundingClientRect().width > innerWidth,
  ).map(el => el.getAttribute("aria-label") || "dialog")), [], "Dialog wider than " + width);
}

// Leave each tab and its unsaved state mounted as the display changes.
async function checkSchedule(page, kind) {
  const panel = page.getByRole("region", {name:"Designer schedule"});
  const design = kind === "design";
  const id = await page.locator(design ? "[data-request][aria-pressed=true]" : "[data-order][aria-pressed=true]")
    .getAttribute(design ? "data-request" : "data-order");
  assert.match(await panel.innerText(), design ? /Pending review/ : /Standard/);
  await button(page, "Edit designer schedule").tap();
  const priority = panel.getByLabel("Designer priority");
  const mockup = panel.getByLabel("Mockup due");
  const print = panel.getByLabel("Print files due");
  const save = button(page, "Save & update Discord");
  await priority.selectOption("priority");
  await mockup.fill("2027-01-11");
  await print.fill("2027-01-10");
  assert.equal(await save.isDisabled(), true);
  await print.fill("2027-01-13");
  for (const [w, h] of [[320, 580], [382, 580], [951, 585]]) {
    await resizeDuo(page, w, h);
    await layout(page, kind + "-schedule-" + w);
    assert.ok((await priority.boundingBox()).height >= 44);
    assert.equal(await mockup.inputValue(), "2027-01-11");
    assert.equal(await print.inputValue(), "2027-01-13");
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  const posted = [];
  const next = {priority:"priority", override:"priority", automatic:"standard", mockupDue:"2027-01-11",
    printFilesDue:"2027-01-13", linked:false, discordLinked:true, version:"next"};
  await page.route("**/api/admin/designer-schedule**", async route => {
    if (route.request().method() === "GET") return route.fulfill({json:{schedule:next}});
    posted.push(route.request().postDataJSON());
    if (posted.length === 3) return route.fulfill({status:409, json:{error:"Schedule changed."}});
    const synced = posted.length === 2;
    return route.fulfill({json:{schedule:next, synced, message:synced ? "Discord updated." : "Discord unavailable."}});
  });
  await save.tap();
  await button(page, "Retry Discord").waitFor();
  assert.equal(await mockup.inputValue(), next.mockupDue);
  assert.equal(await priority.inputValue(), "priority");
  assert.deepEqual(posted[0], { [design ? "designRequestId" : "teamOrderId"]:id, priority:"priority",
    version:posted[0].version, mockupDue:next.mockupDue, printFilesDue:next.printFilesDue });
  assert.ok(posted[0].version);
  await button(page, "Retry Discord").tap();
  await panel.getByText("Discord updated.").waitFor();
  assert.deepEqual(posted[1], {...posted[0], version:"next"});
  assert.match(await panel.innerText(), /Jan 11, 2027/);
  await button(page, "Edit designer schedule").tap();
  await priority.selectOption("standard");
  await save.tap();
  await button(page, "Discard draft & reload").tap();
  await button(page, "Edit designer schedule").waitFor();
  assert.match(await panel.innerText(), /Priority/);
}

async function checkDuo(page, kind) {
  const design = kind === "design";
  const list = page.locator(".sq-split > section");
  const detail = page.locator(".sq-split > aside");
  const row = name => list.locator(design ? "[data-request]" : "[data-order]").filter({hasText:name});
  const tab = name => detail.getByRole("button", {name, exact:true});
  const back = button(page, /Back to (requests|orders)/);
  for (const width of [320, 382]) {
    await resizeDuo(page, width, 580);
    const nav = page.getByRole("navigation", {name:"Order and design queues"});
    assert.equal(await nav.getByRole("link").count(), 2);
    const menu = await page.locator(".crm-menu").boundingBox();
    const dialer = await button(page, "Dialer").boundingBox();
    assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth), "Clipped queue links at " + width);
    assert.ok(menu.x + menu.width <= dialer.x && dialer.x + dialer.width <= width, "Overlapping menu at " + width);
    if (width === 320) await layout(page, kind + "-list-320");
  }
  for (const [width, small, large] of duo) {
    for (const height of [small, large]) {
      await resizeDuo(page, width, height);
      assert.ok(await list.isVisible());
      assert.equal(await detail.isVisible(), width === 951, "Unexpected list layout at " + width);
      const first = await row(names[0]).boundingBox();
      assert.ok(first.y + 44 <= height, "No usable order or request visible at " + width + "×" + height);
      if (height === small) await layout(page, kind + "-list-" + width);
    }
  }
  await resizeDuo(page, 382, 580);
  await button(page, "Dialer").tap();
  await resizeDuo(page, 594, 368);
  await button(page, "Close").tap();
  await resizeDuo(page, 382, 580);
  const refine = button(page, "Filter and sort");
  await refine.tap();
  const sort = page.getByLabel("Sort queue");
  await sort.selectOption("qty");
  await layout(page, kind + "-filters-382");
  await refine.tap();
  assert.ok(!(await sort.isVisible()));
  await refine.tap();
  assert.equal(await sort.inputValue(), "qty");
  await sort.selectOption("priority");
  await refine.tap();
  const other = names[design ? 5 : 1];
  await row(other).tap();
  await tab("Messages").tap();
  for (const [width, small, large] of duo) {
    for (const height of [small, large]) {
      await resizeDuo(page, width, height);
      assert.ok(await detail.getByRole("heading", { name:other, exact:true }).isVisible());
      assert.equal(await tab("Messages").getAttribute("aria-pressed"), "true");
      assert.equal(await list.isVisible(), width === 951, "Unexpected detail layout at " + width);
      if (width === 951) {
        const left = await list.boundingBox(), right = await detail.boundingBox();
        assert.ok(left.x + left.width <= right.x, "Both panes should fit side by side");
      } else {
        await back.tap({trial:true});
      }
      if (height === small) await layout(page, kind + "-messages-" + width);
    }
  }
  await back.tap();
  await row(names[0]).tap();
  await checkSchedule(page, kind);
  await resizeDuo(page, 951, 585);
  if (design) {
    await tab("Proofs").tap();
    await button(page, /Compare proofs/).tap();
    await button(page, "Old artwork").tap();
    const preview = page.getByRole("dialog", { name: "Proof preview" });
    for (const [width, height] of duo) {
      await resizeDuo(page, width, height);
      assert.ok(await preview.isVisible());
      await button(page, "Close preview").tap({ trial:true });
    }
    await button(page, "Close preview").tap();
    await button(page, "Old artwork").waitFor();
    await layout(page, "design-compare-385");
    return;
  }

  await tab("Messages").tap();
  await button(page, "Reply with invoice").tap();
  const message = page.getByRole("dialog").locator("textarea");
  const draft = "Test draft " + await message.inputValue();
  await message.fill(draft);
  for (const [width, height] of duo) {
    await resizeDuo(page, width, height);
    assert.equal(await message.inputValue(), draft);
    await button(page, "Cancel").tap({trial:true});
  }
  await button(page, "Cancel").tap();
  await tab("Overview").tap();
  await button(page, "Re-send final invoice").tap();
  await resizeDuo(page, 594, 368);
  // Check tap targets with Playwright's actionability checks only. Never submit.
  await button(page, "Re-send invoice").tap({trial:true});
  await layout(page, "order-invoice-594");
  await button(page, "Close invoice").tap();
  await back.tap();
  await row(names[1]).tap();
  await tab("Shipping").tap();
  await button(page, "Compare rates & print label").tap();
  const length = page.getByRole("spinbutton", {name:/length/i});
  await length.fill("27");
  await resizeDuo(page, 951, 585);
  assert.equal(await length.inputValue(), "27");
  await button(page, "Compare rates").tap();
  await button(page, /UPS.*Ground/i).tap();
  await resizeDuo(page, 594, 368);
  await button(page, /Buy this label/).tap({trial:true});
  await layout(page, "order-label-594");
  await button(page, "Close label").tap();
  await button(page, "Add tracking").tap();
  const tracking = page.getByPlaceholder(/e.g. 9400/);
  await tracking.fill("9400000000000000000000");
  for (const [width, height] of duo) {
    await resizeDuo(page, width, height);
    assert.equal(await tracking.inputValue(), "9400000000000000000000");
    await button(page, "Mark shipped").tap({trial:true});
  }
  await button(page, "Close tracking").tap();
}

async function checkSingleMatch(page, kind) {
  const design = kind === "design";
  const search = page.getByRole("searchbox");
  const split = page.locator(".sq-split");
  const list = split.locator(":scope > section");
  const detail = split.locator(":scope > aside");
  const rows = list.locator(design ? "button[data-request]:visible" : "button[data-order]:visible");
  const team = names[design ? 0 : 1];
  const heading = detail.getByRole("heading", { name:team, exact:true });
  async function checkSideBySide() {
    const left = await list.boundingBox(), right = await detail.boundingBox();
    assert.ok(left && right && left.x + left.width <= right.x, kind + " queue should sit alongside details");
  }
  await search.fill(design ? "DR-1000" : "TO-2001");
  await heading.waitFor();
  await detail.getByRole("region", { name:"Designer schedule" }).waitFor();
  await button(page, "Edit designer schedule").waitFor();
  await list.getByRole("navigation", {name:/^Filter /}).waitFor();
  assert.equal(await rows.count(), 0, "Desktop single result must not repeat a list row");
  assert.equal(await list.getByRole("button", {name:/^(Next|Previous) page/}).count(), 0);
  const bounds = await split.boundingBox(), controls = await list.boundingBox(), selected = await detail.boundingBox();
  assert.ok(selected.width >= bounds.width - 2 && controls.y + controls.height <= selected.y + 1,
    kind + " single result should use the full width below filters");
  assert.match(await detail.innerText(), /18 pieces/);
  if (design) {
    await button(page, "Navy and gold").waitFor();
    assert.match(await detail.innerText(), /Changes requested/);
  } else {
    assert.equal(await button(page, "Shipping").getAttribute("aria-pressed"), "true");
    const shipping = await detail.innerText();
    for (const text of [/Ready to ship/, /Requested in hand/, /Merchandise/, /\$540/, /21 Sample Road/]) assert.match(shipping, text);
    assert.equal(shipping.match(/Ready to ship/g)?.length, 1);
    await button(page, "Compare rates & print label").waitFor();
    await button(page, "Add tracking").waitFor();
    await detail.getByRole("link", {name:"Packing slip"}).waitFor();
  }
  await layout(page, kind + "-single-dark");
  const facts = await detail.getByRole("region", { name:"Designer schedule" }).boundingBox();
  const work = await detail.getByRole("navigation").boundingBox();
  assert.ok(facts && work && facts.x + facts.width <= work.x + 1 && facts.y < selected.y + 260,
    kind + " summary should be near the top beside the work area");

  // Folding should restore the queue and keep the selected record and tools.
  await resizeDuo(page, 951, 585);
  await rows.waitFor();
  await checkSideBySide();
  await heading.waitFor();
  await resizeDuo(page, 1440, 940);
  await click(page, "Clear filters");
  assert.equal(await search.inputValue(), "");
  assert.ok(await rows.count() > 1);
  await checkSideBySide();
  await search.fill("no-such-team");
  await detail.waitFor({ state:"hidden" });
  assert.equal(await rows.count(), 0);
  await click(page, design ? "Show all active requests" : "Show all orders");
  assert.equal(await search.inputValue(), "");
  assert.ok(await rows.count() > 1);
  await checkSideBySide();
  await button(page, "Next page").waitFor();
}

async function checkDesigns(page, rosterOrderId) {
  await selectDesign(page, names[0]);
  await button(page, "Navy and gold").waitFor();
  await layout(page, "design-requests");
  await click(page, "Dark mode");
  await page.locator('.crm[data-theme="dark"]').waitFor();
  await layout(page, "design-dark");
  await checkSingleMatch(page, "design");
  await click(page, "Dark mode");
  await selectDesign(page, names[0]);
  await click(page, /Compare proofs/);
  await click(page, "Old artwork");
  await page.getByRole("dialog", {name: "Proof preview"}).waitFor();
  await page.keyboard.press("Escape");
  await click(page, "Messages");
  await page.getByRole("link", {name: "Open conversation & reply"}).waitFor();
  await click(page, "History");
  await page.getByText("Latest proof sent").waitFor();
  await click(page, "Proofs");
  await page.getByLabel("More actions for " + names[0]).click();
  await click(page, "Archive");
  await click(page, "Cancel");
  await page.locator('a[href="/design/status/test-0#design"]').waitFor();
  await click(page, /^Needs action/);
  await selectDesign(page, "Riverside 6");
  assert.equal(await page.getByRole("link", {name: "Open order & roster"}).getAttribute("href"), "/admin/team-order/" + rosterOrderId);
  await selectDesign(page, "Riverside 7");
  await page.getByText(/Automatic proof reminders are on hold/).waitFor();
  assert.equal(await page.getByRole("link", {name:"Follow up", exact:true}).count(), 0);
  await selectDesign(page, names[2]);
  await page.getByRole("link", {name:"Follow up on roster"}).waitFor();
  const quiet = designRow(page, "Riverside 9");
  assert.match(await quiet.innerText(), /Check email before archiving/);
  const quietId = await quiet.getAttribute("data-request");
  await click(page, /^Email review/);
  assert.equal(await page.locator("button[data-request]").count(), 1);
  assert.equal(await page.getByRole("link", {name:"Review before archiving"}).getAttribute("href"), "/admin/design-requests/" + quietId);
  await click(page, /^Approved/);
  assert.equal(await designRow(page, "Riverside 6").count(), 1);
  assert.equal(await designRow(page, names[2]).count(), 1);
  await click(page, /^Closed/);
  assert.equal(await designRow(page, "Riverside 6").count(), 0);
  assert.equal(await designRow(page, names[4]).count(), 1);
  await click(page, /^Waiting/);
  await page.getByRole("heading", {name:names[1]}).waitFor();
  assert.equal(await designRow(page, "Riverside 7").count(), 0);
  assert.match(await designRow(page, "Riverside 8").innerText(), /Reminders on hold/);
  assert.equal(await designRow(page, "Riverside 10").count(), 1);
  await click(page, /^All/);
  await click(page, "Next page");
  assert.equal(await designRow(page, names[0]).count(), 0);
  await click(page, "Previous page");
  const search = page.getByRole("searchbox");
  await search.fill("coach4@example.invalid");
  await page.getByRole("heading", {name:names[4]}).waitFor();
  await button(page, "Edit designer schedule").click();
  await page.getByText(/Shared with TO-2004/).waitFor();
  assert.equal(await page.getByLabel("Print files due").inputValue(), "2027-02-08");
  await button(page, "Cancel").click();
  await page.getByRole("link", {name: "Open order"}).waitFor();
  await search.fill("");
  await click(page, /^Archived/);
  await page.getByRole("heading", {name:"Archived Arrows"}).waitFor();
  await button(page, "Restore").waitFor();
  await click(page, /^All/);
  await page.setViewportSize({width: 390, height: 844});
  await layout(page, "design-mobile");
  await search.fill("DR-1009");
  await selectDesign(page, "Riverside 9");
  await page.getByRole("link", {name:"Review before archiving"}).waitFor();
  await layout(page, "design-mobile-email");
  await click(page, /Back to requests/);
  await search.fill("DR-1006");
  await selectDesign(page, "Riverside 6");
  await page.getByRole("link", {name:"Open order & roster"}).waitFor();
  await layout(page, "design-mobile-roster");
  await click(page, /Back to requests/);
  await search.fill("DR-1000");
  assert.equal(await page.locator("button[data-request]").count(), 1);
  await selectDesign(page, names[0]);
  await button(page, "Navy and gold").waitFor();
  await layout(page, "design-mobile-detail");
  await click(page, /Back to requests/);
  await designRow(page, names[0]).waitFor();
}

async function checkOrders(page) {
  const order = name => page.locator("button[data-order]").filter({ hasText: name });
  const search = page.getByRole("searchbox");
  const detail = page.locator(".oq-detail");
  await order(names[0]).click();
  assert.equal(await order(names[0]).locator(".oq-qty").innerText(), "18");
  await layout(page, "team-orders");
  await click(page, "Dark mode");
  await page.locator('.crm[data-theme="dark"]').waitFor();
  await layout(page, "orders-dark");
  await checkSingleMatch(page, "orders");
  await click(page, "Dark mode");
  await order(names[0]).click();
  await click(page, "Re-send final invoice");
  await page.getByText(/Resending uses the existing Stripe link/).waitFor();
  await click(page, "Close invoice");
  await click(page, "Messages");
  await click(page, "Reply with invoice");
  assert.ok((await page.getByRole("dialog").locator("textarea").inputValue()).includes(origin + "/balance"));
  await click(page, "Cancel");
  await click(page, "History");
  await page.getByText("Final invoice email accepted").waitFor();
  await page.getByText("More actions", {exact:true}).click();
  await button(page, "Archive").waitFor();
  await click(page, "Shipping");
  await detail.getByText(/Confirm final payment/).waitFor();
  await button(page, "Update production tracking").waitFor();
  await detail.getByText("In transit", { exact: true }).waitFor();

  await click(page, /^Ready /);
  await order(names[1]).click();
  await button(page, "Add tracking").waitFor();
  await layout(page, "shipping");
  await click(page, "Compare rates & print label");
  await page.getByText(/Package weight/).waitFor();
  await page.getByRole("spinbutton", {name:/length/i}).fill("27");
  await click(page, "Compare rates");
  await button(page, /UPS.*Ground/i).waitFor();
  await page.getByText(/27 ×/).waitFor();
  await layout(page, "shipping-rates");
  await click(page, "Close label");
  await click(page, "Add tracking");
  await page.getByPlaceholder(/e.g. 9400/).fill("9400000000000000000000");
  await click(page, "Close tracking");
  await order(names[3]).click();
  await button(page, "Mark customer picked up").waitFor();
  assert.equal(await button(page, "Add tracking").count(), 0);
  await click(page, /^Shipped /);
  await detail.getByRole("heading", {name:names[2]}).waitFor();
  await page.getByRole("link", {name:/Reprint label/}).waitFor();
  await button(page, /Buy another label/).waitFor();

  await click(page, /^All /);
  await click(page, "Next page");
  assert.equal(await order(names[0]).count(), 0);
  await click(page, "Previous page");
  await search.fill("1Z0000000000000000");
  await detail.getByRole("heading", {name:names[0]}).waitFor();
  await search.fill("");
  await page.getByLabel("Filter by stage").selectOption("in_production");
  await detail.getByRole("heading", {name:names[0]}).waitFor();
  assert.equal(await page.locator("button[data-order]:visible").count(), 0);
  await page.getByLabel("Filter by stage").selectOption("");
  await page.getByLabel("Sort queue").selectOption("deposit");
  await page.getByText(/Archived team orders/).click();
  await button(page, "Restore").waitFor();
  await page.setViewportSize({width:390, height:844});
  await page.evaluate(() => scrollTo(0, 0));
  await layout(page, "orders-mobile");
  await search.fill("TO-2000");
  assert.equal(await page.locator("button[data-order]").count(), 1);
  await order(names[0]).click();
  await button(page, /Back to orders/).waitFor();
  await layout(page, "orders-mobile-detail");
  await click(page, /Back to orders/);
  await order(names[0]).waitFor();
}

async function run(pg) {
  const from = path.resolve("src/app/globals.css");
  const source = fs.readFileSync(from, "utf8").replace('"tailwindcss";', '"tailwindcss" source(none); @source "../components/**/*.tsx"; @source "admin/**/*.tsx";');
  const {css} = await postcss([tailwind()]).process(source, { from });
  console.log("Compiled queue styles.");
  const {designs, orders} = await fixtures(pg);
  const {loadTeamOrders} = require("../src/app/admin/team-orders/data");
  const { rows } = await loadTeamOrders();
  assert.equal(lookups, 0, "Queue should render without waiting for any carriers");
  const { GET: inbound } = require("../src/app/api/admin/team-order/inbound-status/route");
  const lookup = id => inbound(new Request(origin + "/api/admin/team-order/inbound-status?id=" + id));
  assert.equal((await lookup("invalid")).status, 400);
  assert.equal((await lookup(orders[1].id)).status, 404);
  assert.equal((await (await lookup(orders[0].id)).json()).scan.status, "In transit");
  assert.equal(lookups, 1);
  const example = rows.find(row => row.o.id === orders[0].id);
  assert.equal(example.balanceDue, 27000);
  assert.equal(example.lastEmail?.accepted, true);
  assert.equal(example.reply?.body, "Is my order ready?");
  assert.equal(example.o.shippingAddress.state, "GA");
  assert.equal(example.pieces, 18);
  const shared = rows.find(row => row.o.id === orders[4].id).schedule;
  assert.equal(shared.priority, "rush");
  assert.equal(shared.linkedReference, designs[4].reference);
  assert.equal(shared.printFilesDue, "2027-02-08");
  const {getDesignQueueDetails} = require("../src/components/design-queue-details");
  const details = Object.fromEntries(await Promise.all(designs.map(async d => [d.id, await getDesignQueueDetails(d.id)])));
  assert.equal(details[designs[0].id].current[0].label, "Navy and gold");
  console.log("Verified synthetic invoice, roster, address, reply and proof data.");
  const browser = await (useWebKit ? webkit : chromium).launch();
  try {
    await preview(browser, css, "design-requests", details, page => checkDesigns(page, orders[6].id));
    await preview(browser, css, "team-orders", {}, checkOrders);
    await preview(browser, css, "design-requests", details, page => checkDuo(page, "design"), true);
    await preview(browser, css, "team-orders", {}, page => checkDuo(page, "orders"), true);
    role = "designer";
    assert.equal((await lookup(orders[0].id)).status, 403);
    assert.equal(lookups, 1);
    const TeamOrders = require("../src/app/admin/team-orders/page").default;
    const production = await TeamOrders({ searchParams: Promise.resolve({}) });
    const html = require("react-dom/server").renderToStaticMarkup(production);
    assert.match(html, /Production Orders \(4\)/);
    assert.match(html, /Tracking workspace/);
    assert.match(html, /Print files due/);
    assert.doesNotMatch(html, /Edit designer schedule/);
    assert.doesNotMatch(html, /Test Coach|@example.invalid|Sample Road|invoiceUrl|test-order-|\$270/);
    console.log("Passed restricted production order view.");
    const restricted = await getDesignQueueDetails(designs[0].id);
    assert.equal(restricted.approvalUrl, null);
    await preview(browser, css, "design-requests", {[designs[0].id]: restricted}, async page => {
      await selectDesign(page, names[0]);
      await button(page, "Navy and gold").waitFor();
      assert.equal(await button(page, "Edit designer schedule").count(), 0);
      assert.equal(await page.getByRole("region", {name:"Designer schedule"}).count(), 1);
      assert.doesNotMatch(await page.locator(".crm-main").textContent(), /Test Coach|@example.invalid|Customer page|More actions/);
    });
  } finally {
    await browser.close();
  }
}

const pg = new PGlite();
run(pg).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());
