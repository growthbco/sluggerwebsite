// One-time production release step. Run only after a successful Next build.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

export function migration() {
  const ddl = readFileSync("drizzle/0101_customer_crm.sql", "utf8");
  const hash = createHash("sha256").update(ddl).digest("hex");
  if (hash !== "d5f47da6e642e3ca10e031d99429f9c74d558c56afd66bb9942766259585bdd3") {
    throw new Error("Unexpected CRM migration content");
  }
  // One statement, one transaction. Never advance a stale Drizzle journal.
  return `DO $crm$
  DECLARE latest bigint;
  BEGIN
    SET LOCAL search_path = pg_catalog, public;
    SET LOCAL lock_timeout = '5s';
    PERFORM pg_advisory_xact_lock(1797685200000);
    IF to_regclass('public.team_orders') IS NULL OR to_regclass('public.design_requests') IS NULL
      OR to_regclass('public.customers') IS NULL OR to_regclass('public.custom_invoices') IS NULL THEN
      RAISE EXCEPTION 'Expected Slugger schema missing';
    END IF;
    SET LOCAL search_path = public;
    IF to_regclass('public.crm_activity') IS NULL AND to_regclass('public.crm_costs') IS NULL
      AND to_regclass('public.crm_reminder_claims') IS NULL THEN
      ${ddl}
    END IF;

    PERFORM id, email, actor, action, detail, created_at FROM public.crm_activity LIMIT 0;
    PERFORM id, kind, record_id, production, shipping, other, revision FROM public.crm_costs LIMIT 0;
    PERFORM key, created_at FROM public.crm_reminder_claims LIMIT 0;
    IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace
        AND relname IN ('crm_activity','crm_costs','crm_reminder_claims')
        AND relkind = 'r' AND relrowsecurity AND NOT row_security_active(oid)
        AND has_table_privilege(oid, 'SELECT') AND has_table_privilege(oid, 'INSERT')
        AND has_table_privilege(oid, 'UPDATE') AND has_table_privilege(oid, 'DELETE')) <> 3
      OR to_regclass('public.crm_activity_email_at') IS NULL
      OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid = to_regclass('public.crm_costs_record')
                     AND indisunique AND indisvalid) THEN
      RAISE EXCEPTION 'CRM schema or role check failed';
    END IF;
    IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
      SELECT max(created_at) INTO latest FROM drizzle.__drizzle_migrations;
      IF latest = 1788875846951 THEN
        INSERT INTO drizzle.__drizzle_migrations(hash, created_at) VALUES ('${hash}', 1797685200000);
      ELSIF latest = 1797685200000 AND NOT EXISTS (
        SELECT FROM drizzle.__drizzle_migrations WHERE created_at = latest AND hash = '${hash}'
      ) THEN
        RAISE EXCEPTION 'Conflicting CRM migration';
      END IF;
    END IF;
  END $crm$;`;
}

const env = process.env;
if (env.VERCEL_ENV === "production") {
  if (env.VERCEL_GIT_REPO_OWNER !== "growthbco" || env.VERCEL_GIT_REPO_SLUG !== "sluggerwebsite"
      || env.VERCEL_GIT_COMMIT_REF !== "main" || !env.DATABASE_URL) {
    throw new Error("Expected Slugger production build");
  }
  const sql = neon(env.DATABASE_URL);
  await sql.query(migration());
  console.log("Verified Slugger CRM tables and access");
}
