-- Apply before enabling the content queue. No order changes or publishing jobs.
CREATE TABLE IF NOT EXISTS marketing_posts (
  order_id uuid NOT NULL REFERENCES team_orders(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('facebook','instagram','google')),
  caption text NOT NULL,
  artwork text,
  market text NOT NULL,
  service text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('draft','ready','posted','skipped')),
  revision integer NOT NULL DEFAULT 1,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  PRIMARY KEY (order_id, channel),
  CHECK ((stage = 'posted') = (posted_at IS NOT NULL))
);
ALTER TABLE marketing_posts ENABLE ROW LEVEL SECURITY;
