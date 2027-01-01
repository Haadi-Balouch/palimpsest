# Palimpsest Operations & Release Guide (Student 241838)

## 1. Local Development Launch
```bash
npm ci
npm run train
npm run build
npm run check
npm test
npm start
```
Open `http://127.0.0.1:3000/` in three browser profiles (`curator`/`curator-local`, `examiner`/`examiner-local`, `historian`/`historian-local`).

## 2. Rehearsals & Replay
- **Flood Depositions**:
  ```bash
  node scripts/field.cjs data/hearing.json hearing
  node scripts/replay.cjs exports/hearing.json 3
  node scripts/replay.cjs exports/hearing.json
  ```
- **Ash Copy**:
  ```powershell
  $env:COLLECTION="ash"; $env:DB_FILE="ash.sqlite"; npm start
  # In second terminal:
  $env:COLLECTION="ash"; node scripts/field.cjs data/appeal.json appeal
  $env:COLLECTION="ash"; node scripts/replay.cjs exports/appeal.json
  ```

## 3. Distributed Docker Compose Stack
```bash
node scripts/setup.cjs
docker build -t palimpsest:local .
docker compose up --no-build -d --wait
docker compose ps
```
- **NGINX Load Balancer**: `http://127.0.0.1:8080/` (distributes across `east:3000` and `west:3000`, blocks `/metrics` externally)
- **PostgreSQL 17 & Redis 7**: internal Compose network only (off public ports)
- **Prometheus**: `http://127.0.0.1:9090/` (scrapes `job_name: palimpsest`, evaluates `ops/alerts.yml`)
- **Grafana**: `http://127.0.0.1:3100/` (`admin` / `GRAFANA_PASSWORD` from `.env`, auto-provisioned `Palimpsest | Network` dashboard)

## 4. Redis Caching Strategy
- **Key structure**: `folio:<id>:live` (TTL 20s) for live view; `folio:<id>:v<n>` (TTL 300s) for immutable historical versions.
- **Invalidation**: `folio:<id>:live` is deleted immediately upon every committed write transaction.
- **Fallback**: `disableOfflineQueue: true` with `.catch(() => null)` allows all essential decisions and reads to continue directly against PostgreSQL when Redis is unavailable (`X-Cache: BYPASS`).

## 5. PostgreSQL Locking & Migrations
- **Lock acquisition order**: (1) `pg_advisory_xact_lock(hashtext($1))` scoped to folio ID (serialises both new and existing folios), followed by (2) `SELECT ... FOR UPDATE` (`pessimistic_write`) on the `folio` row. Unrelated folios hash to different lock keys and proceed concurrently.
- **Schema & Migrations**: `ops/schema.sql` initialises `schema_migrations`, `folio`, and `decision` with `UNIQUE(folio, version)` and `UNIQUE(folio, key)`. Versioned upgrades are in `ops/migrations/002_decision_indexes.sql`.

## 6. Alerting & Incident Response
- **LossOfRedundancy**: `sum(up{job="palimpsest"}) < 2` for 15s -> inspect `docker compose ps`, restart failed replica (`docker compose up -d east`), verify `up == 2`.
- **DegradedUserExperience**: p95 latency > 0.5s or 5xx ratio > 1% over 2m for 30s -> inspect Grafana latency/error panels, Redis health, and DB locks.
- **Rollback**: `ops/release.sh` tracks active immutable image digest in `$RELEASE_DIR/active` and automatically restores the previous digest if health check or authenticated rehearsal fails.
