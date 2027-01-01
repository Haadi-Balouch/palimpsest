CREATE TABLE IF NOT EXISTS schema_migrations (
  version varchar PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS folio (
  id varchar PRIMARY KEY,
  state text NOT NULL
);
CREATE TABLE IF NOT EXISTS decision (
  seq serial PRIMARY KEY,
  folio varchar NOT NULL REFERENCES folio(id),
  version integer NOT NULL,
  actor varchar NOT NULL,
  key varchar NOT NULL,
  command text NOT NULL,
  snapshot text NOT NULL,
  "at" varchar NOT NULL,
  UNIQUE(folio, version),
  UNIQUE(folio, key)
);
CREATE INDEX IF NOT EXISTS idx_decision_actor_at ON decision (actor, "at");
INSERT INTO schema_migrations (version) VALUES ('001_initial_schema') ON CONFLICT DO NOTHING;
