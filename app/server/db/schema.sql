-- Krishi Kraft schema. Idempotent: safe to run on every boot.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('farmer', 'buyer', 'admin')),
  org_name      TEXT,                       -- buyers: the company / enterprise
  state         TEXT,
  district      TEXT,
  lat           DOUBLE PRECISION,
  lng           DOUBLE PRECISION,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Satellite fire detections (NASA FIRMS) or clearly flagged sample data.
CREATE TABLE IF NOT EXISTS fire_detections (
  id            BIGSERIAL PRIMARY KEY,
  external_key  TEXT NOT NULL UNIQUE,       -- lat|lng|date|time|satellite: makes re-syncs idempotent
  detected_on   DATE NOT NULL,
  lat           DOUBLE PRECISION NOT NULL,
  lng           DOUBLE PRECISION NOT NULL,
  frp           DOUBLE PRECISION,           -- fire radiative power, MW (intensity)
  confidence    TEXT,
  satellite     TEXT,
  state         TEXT NOT NULL,
  district      TEXT NOT NULL,              -- nearest district centre (approximate)
  source        TEXT NOT NULL CHECK (source IN ('firms', 'sample'))
);
CREATE INDEX IF NOT EXISTS fire_detections_day_idx ON fire_detections (detected_on);
CREATE INDEX IF NOT EXISTS fire_detections_district_idx ON fire_detections (district, detected_on);

CREATE TABLE IF NOT EXISTS stubble_listings (
  id               SERIAL PRIMARY KEY,
  farmer_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title            TEXT NOT NULL,
  straw_type       TEXT NOT NULL CHECK (straw_type IN ('paddy', 'wheat', 'other')),
  quantity_tonnes  NUMERIC(10,2) NOT NULL CHECK (quantity_tonnes > 0),
  remaining_tonnes NUMERIC(10,2) NOT NULL CHECK (remaining_tonnes >= 0),
  price_per_tonne  NUMERIC(10,2) NOT NULL CHECK (price_per_tonne > 0),   -- INR
  state            TEXT NOT NULL,
  district         TEXT NOT NULL,
  lat              DOUBLE PRECISION,
  lng              DOUBLE PRECISION,
  available_from   DATE NOT NULL,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sold_out', 'closed')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (remaining_tonnes <= quantity_tonnes)
);
CREATE INDEX IF NOT EXISTS stubble_listings_status_idx ON stubble_listings (status, district);
CREATE INDEX IF NOT EXISTS stubble_listings_farmer_idx ON stubble_listings (farmer_id);

CREATE TABLE IF NOT EXISTS offers (
  id              SERIAL PRIMARY KEY,
  listing_id      INTEGER NOT NULL REFERENCES stubble_listings(id) ON DELETE CASCADE,
  buyer_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quantity_tonnes NUMERIC(10,2) NOT NULL CHECK (quantity_tonnes > 0),
  price_per_tonne NUMERIC(10,2) NOT NULL CHECK (price_per_tonne > 0),
  message         TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS offers_listing_idx ON offers (listing_id, status);
CREATE INDEX IF NOT EXISTS offers_buyer_idx ON offers (buyer_id);

-- Community collection target per district (tonnes sold through the platform in a calendar year).
CREATE TABLE IF NOT EXISTS collection_targets (
  district      TEXT PRIMARY KEY,
  state         TEXT NOT NULL,
  target_tonnes NUMERIC(12,2) NOT NULL CHECK (target_tonnes > 0)
);
