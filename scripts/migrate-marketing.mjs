// Production-only release step. No secrets or order data emitted.
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
const { VERCEL_ENV, VERCEL_PROJECT_ID, DATABASE_URL } = process.env;
async function migrate() {
  if (VERCEL_ENV !== "production") {
    console.log("Skipping the marketing migration outside production.");
    return;
  }
  if (VERCEL_PROJECT_ID !== "prj_qedJAAdpdX4RZMkdSibv9sIqP8gw" || !DATABASE_URL) {
    throw Error("Unexpected deployment target.");
  }
  const db = neon(DATABASE_URL);
  const migration = readFileSync(new URL("./migrations/2026-12-27-marketing-posts.sql", import.meta.url), "utf8");
  const [create, secure, end] = migration.split(";");
  if (end?.trim() !== "" || !create.includes("CREATE TABLE IF NOT EXISTS marketing_posts") ||
      secure.trim() !== "ALTER TABLE marketing_posts ENABLE ROW LEVEL SECURITY") throw Error("Check migration.");
  const [existing] = await db.query("select to_regclass('public.marketing_posts') is not null as present");
  const verify = "SELECT order_id, channel, caption, artwork, market, service, stage, revision, updated_by, updated_at, posted_at FROM public.marketing_posts LIMIT 0";
  if (!existing.present) {
    await db.transaction([db.query("SET LOCAL lock_timeout = '4s'"), db.query(create), db.query(secure), db.query(verify)]);
  } else {
    await db.query(verify);
  }
  const [access] = await db.query("SELECT relrowsecurity AND NOT row_security_active(oid) AND has_table_privilege(oid, 'SELECT') AND has_table_privilege(oid, 'INSERT') AND has_table_privilege(oid, 'UPDATE') AS ok FROM pg_class WHERE oid = 'public.marketing_posts'::regclass");
  if (!access?.ok) throw Error("Review the table owner and permissions.");
  console.log("Marketing posts table and CRM access verified.");
}
migrate().catch(() => {
  console.error("Marketing table verification failed. Keep the previous deployment active.");
  process.exitCode = 1;
});
