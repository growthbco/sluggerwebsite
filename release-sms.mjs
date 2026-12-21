// One release only. Only the approved additive scheduled SMS migration runs.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

export function migration() {
  const ddl = readFileSync("drizzle/0104_scheduled_sms.sql", "utf8");
  const hash = createHash("sha256").update(ddl).digest("hex");
  if (hash !== "b525d677db54ee41a516691215540af9bf9d15cf372bde5770f660539723fda8") throw Error("Unexpected SMS migration");
  return `DO $sms$
  DECLARE latest bigint;
  BEGIN
    SET LOCAL search_path = public;
    SET LOCAL lock_timeout = '5s';
    PERFORM pg_advisory_xact_lock(1797940800000);
    PERFORM phone, name, do_not_call_at, follow_up_status, call_outcome FROM public.sms_contacts LIMIT 0;
    PERFORM phone, direction, channel, body, media_count, media_urls, staff, twilio_sid FROM public.sms_messages LIMIT 0;
    IF to_regclass('public.scheduled_sms') IS NULL THEN
      ${ddl}
    END IF;
    PERFORM id, phone, body, media_urls, staff, send_at, status, detail, twilio_sid, created_at, updated_at
      FROM public.scheduled_sms LIMIT 0;
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.scheduled_sms'::regclass AND relkind='r'
      AND relrowsecurity AND NOT row_security_active(oid)
      AND has_table_privilege(oid,'SELECT') AND has_table_privilege(oid,'INSERT') AND has_table_privilege(oid,'UPDATE'))
      OR to_regclass('public.scheduled_sms_due_idx') IS NULL
      OR NOT EXISTS (SELECT FROM pg_index WHERE indrelid='public.scheduled_sms'::regclass AND indisprimary AND indisvalid)
    THEN RAISE EXCEPTION 'Scheduled SMS schema or grants unavailable'; END IF;
    IF EXISTS (SELECT FROM public.scheduled_sms WHERE status IN ('pending','sending')) THEN
      RAISE EXCEPTION 'Review existing SMS queue before activation';
    END IF;
    IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
      SELECT max(created_at) INTO latest FROM drizzle.__drizzle_migrations;
      IF latest = 1797854400000 THEN
        INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('${hash}',1797940800000);
      ELSIF latest >= 1797940800000 AND NOT EXISTS (
        SELECT FROM drizzle.__drizzle_migrations WHERE created_at=1797940800000 AND hash='${hash}'
      ) THEN RAISE EXCEPTION 'Conflicting SMS migration'; END IF;
    END IF;
  END $sms$;`;
}

const env = process.env;
if (env.VERCEL_ENV === "production") {
  if (env.VERCEL_GIT_REPO_OWNER !== "growthbco" || env.VERCEL_GIT_REPO_SLUG !== "sluggerwebsite"
      || env.VERCEL_GIT_COMMIT_REF !== "main" || !env.DATABASE_URL || env.SCHEDULED_SMS_ENABLED !== "true"
      || !env.CRON_SECRET || !env.BLOB_READ_WRITE_TOKEN || !env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN
      || !(env.TWILIO_MESSAGING_SERVICE_SID || env.TWILIO_FROM)) throw Error("Expected Slugger production SMS settings");
  await neon(env.DATABASE_URL).query(migration());
  console.log("Verified Slugger scheduled SMS schema, empty outbox and privileges");
}
