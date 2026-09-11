-- Additive only: do not backfill or infer placement for existing orders.
ALTER TABLE team_orders ADD COLUMN IF NOT EXISTS name_placement text;
COMMENT ON COLUMN team_orders.name_placement IS
  'Player-name placement: none/front/back. NULL preserves legacy approved-proof placement; never infer from sport on read.';
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'team_orders'::regclass AND conname = 'team_orders_name_placement_check'
  ) THEN
    ALTER TABLE team_orders ADD CONSTRAINT team_orders_name_placement_check
      CHECK (name_placement IS NULL OR name_placement IN ('none', 'front', 'back'));
  END IF;
END $$;
