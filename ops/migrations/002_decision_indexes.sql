-- Migration 002: Add actor/timestamp lookup index and preserve all existing folio records
CREATE INDEX IF NOT EXISTS idx_decision_actor_at ON decision (actor, "at");
CREATE INDEX IF NOT EXISTS idx_decision_folio_at ON decision (folio, "at");
INSERT INTO schema_migrations (version) VALUES ('002_decision_indexes') ON CONFLICT DO NOTHING;
