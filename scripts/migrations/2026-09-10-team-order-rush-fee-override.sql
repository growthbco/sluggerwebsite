-- Standalone, additive staff-pricing migration. Apply before deploying code
-- that selects this column. Existing orders retain NULL/default Rush pricing.
-- This migration does not update orders, payments, or customer acceptances.
ALTER TABLE "team_orders"
  ADD COLUMN IF NOT EXISTS "rush_fee_override_cents" integer;

COMMENT ON COLUMN "team_orders"."rush_fee_override_cents" IS
  'Staff-owned Rush fee override in cents: NULL uses the normal fee; 0 waives only the fee while retaining Rush service.';
