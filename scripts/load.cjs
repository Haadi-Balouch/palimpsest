const fs = require("node:fs");
const os = require("node:os");
const { login } = require("./rehearsal.cjs");

const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const SEED = Number(process.env.LOAD_SEED || 20270101);
const WARMUP_READS = Number(process.env.WARMUP_READS || 100);
const TOTAL_OPS = Number(process.env.TOTAL_OPS || 1000);
const CLIENTS = Number(process.env.CONCURRENCY || 20);
const DECISION_FOLIOS = Number(process.env.DECISION_FOLIOS || 120);
const RUN_ID = process.env.RUN_ID || `run-${SEED}-${Date.now()}`;

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function rawReq(path, token, body) {
  const t0 = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const r = await fetch(base + "/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await r.text();
    const ms = performance.now() - t0;
    return {
      ok: r.ok,
      status: r.status,
      ms,
      node: r.headers.get("x-node") || "unknown",
      cache: r.headers.get("x-cache") || "none",
      body: text ? JSON.parse(text) : null,
      timeout: false,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ms: performance.now() - t0,
      node: "error",
      cache: "none",
      body: { error: err.message },
      timeout: err.name === "AbortError",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function run() {
  const curator = await login("curator");
  const historian = await login("historian");
  const rng = mulberry32(SEED);

  // 1. Warmup: 100 reads
  for (let i = 0; i < WARMUP_READS; i++) {
    await rawReq("api/folio/citadel", historian);
  }

  // 2. Build deterministic workload of TOTAL_OPS (1000) operations:
  //    DECISION_FOLIOS (120) independent open decisions + 20 deliberate conflicts + rest reads
  const ops = [];
  for (let i = 0; i < DECISION_FOLIOS; i++) {
    ops.push({
      kind: "decision",
      folio: `load-${SEED % 10000}-${i}`,
      key: `open-${RUN_ID}-${i}`,
      body: { action: "open", version: 0, key: `open-${RUN_ID}-${i}` },
    });
  }
  for (let i = 0; i < 20; i++) {
    ops.push({
      kind: "deliberate-conflict",
      folio: "citadel",
      body: { action: "open", version: 999, key: `conflict-${RUN_ID}-${i}` },
    });
  }
  while (ops.length < TOTAL_OPS) {
    const pick = Math.floor(rng() * 10);
    ops.push({
      kind: "read",
      folio: pick < 5 ? "citadel" : `load-${SEED % 10000}-${pick}`,
    });
  }
  // Deterministic shuffle
  for (let i = ops.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ops[i], ops[j]] = [ops[j], ops[i]];
  }

  const readLatencies = [];
  const allLatencies = [];
  const byNode = {};
  const acceptedKeys = [];
  const unacknowledged = [];
  let deliberateConflicts = 0;
  let unexpectedFailures = 0;
  let timeouts = 0;

  let cursor = 0;
  const startedAt = performance.now();

  await Promise.all(
    Array.from({ length: CLIENTS }, async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= ops.length) break;
        const op = ops[idx];
        const res =
          op.kind === "read"
            ? await rawReq(`api/folio/${op.folio}`, historian)
            : await rawReq(`api/folio/${op.folio}`, curator, op.body);

        byNode[res.node] = (byNode[res.node] || 0) + 1;
        if (res.timeout) {
          timeouts++;
          if (op.kind === "decision") unacknowledged.push(op);
          continue;
        }
        if (op.kind === "deliberate-conflict") {
          if (res.status === 409) deliberateConflicts++;
          else unexpectedFailures++;
          continue;
        }
        if (res.ok) {
          allLatencies.push(res.ms);
          if (op.kind === "read") readLatencies.push(res.ms);
          if (op.kind === "decision")
            acceptedKeys.push({ folio: op.folio, key: op.key });
        } else if (op.kind === "decision" && res.status === 409) {
          // Folio already opened in a prior run with same seed
          deliberateConflicts++;
        } else {
          unexpectedFailures++;
          if (op.kind === "decision") unacknowledged.push(op);
        }
      }
    }),
  );

  const elapsedSec = (performance.now() - startedAt) / 1000;
  readLatencies.sort((a, b) => a - b);
  allLatencies.sort((a, b) => a - b);
  const percentile = (arr, p) =>
    arr.length
      ? arr[Math.min(arr.length - 1, Math.ceil(arr.length * p) - 1)]
      : null;

  const summary = {
    runId: RUN_ID,
    seed: SEED,
    baseUrl: base,
    hardware: {
      platform: os.platform(),
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model,
      totalMemGB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
    },
    config: {
      warmupReads: WARMUP_READS,
      totalOps: TOTAL_OPS,
      clients: CLIENTS,
      decisionOps: DECISION_FOLIOS,
      deliberateConflictOps: 20,
      readOps: TOTAL_OPS - DECISION_FOLIOS - 20,
    },
    elapsedSeconds: Number(elapsedSec.toFixed(3)),
    throughputOpsPerSec: Number((TOTAL_OPS / elapsedSec).toFixed(2)),
    readP50ms: Number((percentile(readLatencies, 0.5) || 0).toFixed(2)),
    readP95ms: Number((percentile(readLatencies, 0.95) || 0).toFixed(2)),
    overallP50ms: Number((percentile(allLatencies, 0.5) || 0).toFixed(2)),
    overallP95ms: Number((percentile(allLatencies, 0.95) || 0).toFixed(2)),
    okCount: allLatencies.length,
    acceptedDecisions: acceptedKeys.length,
    deliberateConflicts,
    unexpectedFailures,
    timeouts,
    unacknowledgedDecisions: unacknowledged.length,
    requestsByNode: byNode,
  };

  const outIdx = process.argv.indexOf("--out");
  if (outIdx !== -1 && process.argv[outIdx + 1]) {
    fs.mkdirSync("exports", { recursive: true });
    fs.writeFileSync(
      process.argv[outIdx + 1],
      JSON.stringify({ summary, acceptedKeys, unacknowledged }, null, 2),
    );
  }
  console.log(JSON.stringify(summary, null, 2));
  if (unexpectedFailures / TOTAL_OPS >= 0.01) process.exitCode = 1;
}

run();
