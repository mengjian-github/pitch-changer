CREATE TABLE IF NOT EXISTS export_claims (
  claim_id TEXT PRIMARY KEY,
  owner_kind TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  utc_month TEXT NOT NULL,
  source TEXT NOT NULL,
  format TEXT NOT NULL,
  tier TEXT NOT NULL,
  created_at TEXT NOT NULL,
  response_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_export_claims_owner_month ON export_claims (owner_kind, owner_id, utc_month);
CREATE TABLE IF NOT EXISTS export_pack_grants (
  order_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  exports INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS export_subscriptions (
  account_id TEXT PRIMARY KEY,
  plan_code TEXT NOT NULL,
  tier TEXT NOT NULL,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
