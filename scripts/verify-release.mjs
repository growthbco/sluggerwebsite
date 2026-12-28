// This process runs before Next.js. Its test workers get no production
// credentials. The subsequent Next.js build inherits the original environment.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
process.env = {
  PATH: process.env.PATH,
  NODE_ENV: "test",
  NEXT_PUBLIC_SITE_URL: "https://sluggerathletics.com",
};

const required = JSON.parse(readFileSync("tests/required-tests.json", "utf8"));
if (!Array.isArray(required) || required.some(name => typeof name !== "string" || !name.trim())
    || required.length < 39 || new Set(required).size !== required.length) {
  throw new Error("Release blocked. Restore the list of required storefront tests.");
}

// Discover new unit tests automatically. Browser and live integration scripts
// stay separate. Track names so new tests cannot mask a removed check.
const missing = new Set(required);
const files = readdirSync("tests", { recursive: true })
  .filter(name => /\.test\.[cm]?[jt]sx?$/.test(name))
  .sort().map(name => join("tests", name));
if (!files.length) throw new Error("Release blocked. No storefront tests found.");

console.log(`Verifying storefront: ${required.length} required checks, ${files.length} test files.`);
// Fail closed on a crash, timeout or incomplete stream.
process.exitCode = 1;
const results = run({ files, execArgv: ["--import", "tsx"], concurrency: 2, timeout: 90_000 });
let summary;
for await (const { type, data } of results) {
  if (type === "test:summary" && !data.file) summary = data;
  if (type !== "test:pass" && type !== "test:fail") continue;
  if (type === "test:pass" && !data.skip && !data.todo && data.details?.type !== "suite") {
    missing.delete(data.name);
    console.log("PASS", data.name);
  } else if (data.skip || data.todo || type === "test:fail") {
    console.error(data.skip || data.todo ? "INCOMPLETE" : "FAIL",
      data.file ? relative(process.cwd(), data.file) : "", data.name);
    if (data.details?.error) console.error(data.details.error);
  }
}
const counts = summary?.counts;
if (missing.size) console.error("Required checks without a pass:", [...missing]);
if (!summary?.success || !counts || missing.size || counts.passed < required.length ||
    counts.tests !== counts.passed || counts.skipped || counts.todo || counts.cancelled || counts.failed) {
  console.error("Release blocked. Every storefront test must run and pass.", counts);
} else {
  console.log(`Release checks passed: ${counts.passed}/${counts.tests}, including all ${required.length} required tests.`);
  process.exitCode = 0;
}
