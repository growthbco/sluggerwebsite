// One-time Slugger production check after the Next build. Do not run other pending migrations.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

export function migration() {
  const ddl = readFileSync("drizzle/0103_call_results.sql", "utf8");
  const hash = createHash("sha256").update(ddl).digest("hex");
  if (hash !== "b9454ffd4e35b5cdcad396096ec20b719781a48ee6e17bf5203f7e74d40e5026") throw Error("Unexpected call migration");
  return `DO $calls$
  DECLARE latest bigint;
  BEGIN
    SET LOCAL search_path = public;
    SET LOCAL lock_timeout = '5s';
    PERFORM pg_advisory_xact_lock(1797854400000);
    PERFORM phone, do_not_call_at, follow_up_status, next_follow_up_at FROM public.sms_contacts LIMIT 0;
    PERFORM id, reference FROM public.team_orders LIMIT 0;
    PERFORM id, reference FROM public.design_requests LIMIT 0;
    PERFORM id, phone, staff FROM public.sms_messages LIMIT 0;
    IF (to_regclass('public.call_dial_results') IS NULL) <>
        (NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.sms_contacts'::regclass
          AND attname='call_outcome' AND NOT attisdropped)) THEN
      RAISE EXCEPTION 'Partial Calls schema';
    END IF;
    IF to_regclass('public.call_dial_results') IS NULL THEN
      ${ddl}
    END IF;
    PERFORM sid, phone, status, received_at FROM public.call_dial_results LIMIT 0;
    PERFORM call_outcome FROM public.sms_contacts LIMIT 0;
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.call_dial_results'::regclass AND relkind='r'
      AND relrowsecurity AND NOT row_security_active(oid)
      AND has_table_privilege(oid,'SELECT') AND has_table_privilege(oid,'INSERT'))
      OR to_regclass('public.call_result_phone_idx') IS NULL
      OR NOT EXISTS (SELECT FROM pg_index WHERE indrelid='public.call_dial_results'::regclass AND indisprimary AND indisvalid)
    THEN RAISE EXCEPTION 'Calls schema or grants unavailable'; END IF;
    IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
      SELECT max(created_at) INTO latest FROM drizzle.__drizzle_migrations;
      IF latest = 1797768000000 THEN
        INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('${hash}',1797854400000);
      ELSIF latest = 1797854400000 AND NOT EXISTS (
        SELECT FROM drizzle.__drizzle_migrations WHERE created_at=latest AND hash='${hash}'
      ) THEN RAISE EXCEPTION 'Conflicting call migration'; END IF;
      -- Never mark an earlier unverified migration as applied or skip over it.
    END IF;
  END $calls$;`;
}

const env = process.env;
if (env.VERCEL_ENV === "production") {
  if (env.VERCEL_GIT_REPO_OWNER !== "growthbco" || env.VERCEL_GIT_REPO_SLUG !== "sluggerwebsite"
      || env.VERCEL_GIT_COMMIT_REF !== "main" || !env.DATABASE_URL) throw Error("Expected Slugger production");
  const sql = neon(env.DATABASE_URL);
  await sql.query(migration());
  console.log("Verified Slugger Calls schema and privileges");
}
