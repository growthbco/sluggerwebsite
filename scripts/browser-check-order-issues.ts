/** Loopback-only UI test harness. Never forwards a POST or saves a real case.
 * Start the isolated production build on 127.0.0.1:3002 first, then run this
 * script and browser-test http://127.0.0.1:3004/order-issue. */
import { createServer } from "node:http";
import { issueSubmissionSchema } from "../src/lib/order-issue-validation";

const upstream = "http://127.0.0.1:3002";
const server = createServer(async (request, response) => {
  try {
    if (request.method === "POST" && request.url === "/api/order-issues") {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request) {
        const bytes = Buffer.from(chunk);
        size += bytes.length;
        if (size > 3_500_000) {
          response.writeHead(413).end("Local test body limit exceeded");
          return;
        }
        chunks.push(bytes);
      }
      const form = await new Response(Buffer.concat(chunks), {
        headers: { "content-type": request.headers["content-type"] || "" },
      }).formData();
      const parsed = issueSubmissionSchema.safeParse(JSON.parse(String(form.get("details"))));
      const photoCount = form.getAll("photos").length;
      if (!parsed.success || (photoCount < 2 && (parsed.data.photoUnavailableReason?.length || 0) < 20)) {
        response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({
          error: !parsed.success ? parsed.error.issues.map((issue) => issue.message).join(" ") : "Add photos or explain why they are unavailable.",
        }));
        return;
      }
      console.log(JSON.stringify({
        verification: "validated locally; no database, uploads, or Discord calls",
        policyVersion: parsed.data.policyVersion,
        pieces: parsed.data.affectedItems.length,
        photoCount,
        acknowledgments: Object.keys(parsed.data.acknowledgments),
      }));
      response.writeHead(201, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify({ ok: true, reference: "OI-LOCAL-TEST", notificationPending: false }));
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end("This local test harness does not forward mutations.");
      return;
    }
    const path = request.url || "/";
    if (!path.startsWith("/") || path.startsWith("//")) {
      response.writeHead(400).end("Invalid local path");
      return;
    }
    const result = await fetch(`${upstream}${path}`, { method: request.method, redirect: "manual" });
    const headers = Object.fromEntries(result.headers);
    delete headers["content-encoding"];
    delete headers["content-length"];
    delete headers["set-cookie"];
    response.writeHead(result.status, headers);
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.writeHead(502).end("Local browser test failed; check the isolated Next server.");
  }
});

server.listen(3004, "127.0.0.1", () => console.log("Local-only order issue UI check: http://127.0.0.1:3004/order-issue"));
process.once("SIGTERM", () => server.close());
process.once("SIGINT", () => server.close());
