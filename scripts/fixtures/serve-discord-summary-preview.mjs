import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const bundled = await build({
  entryPoints: [fileURLToPath(new URL("./discord-summary-preview.tsx", import.meta.url))],
  bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"development"' },
});
const states = new Map();
function stateFor(scenario) {
  if (!states.has(scenario)) states.set(scenario, { gets: 0, posts: 0, synced: false, released: false, waiting: [] });
  return states.get(scenario);
}
function payload(scenario, state) {
  return {
    threadId: "123456789012345678", discordUrl: "https://discord.com/channels/123456789012345678/234567890123456789",
    sourceUpdatedAt: "2026-09-11T16:00:00Z", botConfigured: scenario !== "missing-bot", storageReady: scenario !== "missing-migration",
    sync: state.synced || ["reconciliation", "stale-source"].includes(scenario) ? {
      messageId: "234567890123456789", pinned: true, syncedAt: "2026-09-11T17:00:00Z",
      sourceUpdatedAt: scenario === "stale-source" ? "2026-09-11T15:00:00Z" : "2026-09-11T16:00:00Z",
      lastError: null, needsReconciliation: scenario === "reconciliation",
    } : null,
    preview: { embeds: [{ title: "CURRENT SUMMARY · DR-FIXTURE · TO-FIXTURE · Example Team", description: "Order phase: quoted · Design: approved. This summary applies only to TO-FIXTURE.", fields: [
      { name: "Design review", value: "Revisions: 3 of 10 used.\nApproval recorded: 2026-09-01 12:00:00 UTC." },
      { name: "Original-order payment — before tax/shipping", value: "Recorded goods/order total: $1,446.00\nRecorded paid: $724.00 (deposit recorded)\nRemaining: $722.00\nRefunds/chargebacks are not reconciled here." },
      { name: "Current holds / staff action", value: "Rush requires recorded full payment.\nPrint-file QA is incomplete. DO NOT PRINT." },
      { name: "DIRECT SHIPPING — SHIP TO", value: "Fixture Recipient\n100 Example Street\nSuite 4\nOcala, FL 34470\nUS" },
    ] }] },
  };
}
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Discord summary local verification</title><style>body{margin:0;background:#121a25;color:#e8ecf2;font:15px/1.5 system-ui}main{max-width:900px;margin:32px auto;padding:24px}h1{font-size:25px}h2{font-size:20px}h3,h4,p{margin:10px 0}nav{display:flex;flex-wrap:wrap;gap:12px;margin:20px 0}a,summary{color:#efbc56}section{margin:24px 0;padding:24px;border:1px solid #364356;border-radius:12px;background:#1d2939}button{font:inherit;padding:10px 18px;background:#eab859;color:#121a25;border:0;border-radius:6px;cursor:pointer}button:disabled{opacity:.45;cursor:default}.whitespace-pre-wrap{white-space:pre-wrap}.break-words{overflow-wrap:anywhere}summary{cursor:pointer}.text-xs{font-size:12px}.text-muted{color:#aebacb}.mt-3{margin-top:12px}.mt-4{margin-top:16px}.flex{display:flex;gap:15px;align-items:center;flex-wrap:wrap}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`;
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const referer = new URL(request.headers.referer ?? "/", "http://127.0.0.1");
  const scenario = url.searchParams.get("scenario") ?? referer.searchParams.get("scenario") ?? "success";
  const state = stateFor(scenario);
  const json = (value, code = 200) => { response.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); response.end(JSON.stringify(value)); };
  if (url.pathname === "/fixture.js") { response.writeHead(200, { "Content-Type": "text/javascript" }); response.end(bundled.outputFiles[0].contents); return; }
  if (url.pathname === "/fixture/metrics") { json({ gets: state.gets, posts: state.posts }); return; }
  if (url.pathname === "/fixture/release") { state.released = true; for (const release of state.waiting) release(); state.waiting = []; json({ ok: true }); return; }
  if (url.pathname === "/api/admin/discord-summary") {
    if (request.method === "POST") {
      state.posts++;
      let body = "";
      for await (const chunk of request) body += chunk;
      if (JSON.parse(body).teamOrderId !== "12345678-1234-4234-8234-123456789abc") { json({ ok: false, error: "Incorrect fixture ID" }, 400); return; }
      console.log(`Fixture ${scenario}: POST ${state.posts}`);
      if (scenario === "failure") { json({ ok: false, error: "Simulated Discord pin failure; summary not confirmed." }, 502); return; }
      state.synced = true; json({ ok: true, summaries: [{ pinned: true, messageId: "234567890123456789" }] }); return;
    }
    state.gets++;
    if (scenario === "loading" && !state.released) await new Promise((resolve) => state.waiting.push(resolve));
    json(payload(scenario, state)); return;
  }
  if (url.pathname === "/favicon.ico") { response.writeHead(204); response.end(); return; }
  state.gets = 0; state.posts = 0; state.synced = false;
  response.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" }); response.end(html);
});
server.listen(0, "127.0.0.1", () => console.log(`Discord summary fixture: http://127.0.0.1:${server.address().port}/?scenario=loading`));
