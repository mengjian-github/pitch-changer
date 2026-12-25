-- Shared idempotence ledger for the platform relay and the site's own webhook,
-- same DDL lib/shipsite-relay.mjs creates for itself.
CREATE TABLE IF NOT EXISTS shipsite_relay_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at_ms INTEGER NOT NULL
);
