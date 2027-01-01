const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const PORT = 3456;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_FILE = path.join("exports", `test-e2e-${Date.now()}.sqlite`);

let server;

async function http(p, token, body) {
  const r = await fetch(`${BASE}/${p}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: r.status, ok: r.ok, headers: r.headers, body: json };
}

async function login(name) {
  const r = await http("login", "", { name, password: `${name}-local` });
  assert.equal(r.status, 201);
  return r.body.token;
}

before(async () => {
  fs.mkdirSync("exports", { recursive: true });
  server = spawn(process.execPath, ["dist/main.js"], {
    env: { ...process.env, PORT: String(PORT), DB_FILE, COLLECTION: "flood" },
    stdio: "ignore",
  });
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((res) => setTimeout(res, 150));
  }
  throw new Error("Server did not start in time");
});

after(() => {
  if (server) server.kill();
  try {
    fs.unlinkSync(DB_FILE);
  } catch {}
});

test("27. E2E Journey 1: Full Flood Depositions hearing from Sealed to Published + historical reproduction", async () => {
  const curator = await login("curator");
  const examiner = await login("examiner");
  const historian = await login("historian");
  const id = "e2e-flood";

  const hearing = require("../data/hearing.json");
  let v = 0;
  for (const cmd of hearing) {
    const tok =
      cmd.action === "record" || cmd.action === "revise"
        ? examiner
        : cmd.action === "publish"
          ? historian
          : curator;
    const r = await http(`api/folio/${id}`, tok, {
      ...cmd,
      version: v,
      key: `flood-${v}-${cmd.action}`,
    });
    assert.equal(r.status, 201);
    assert.ok(r.headers.get("x-request-id"));
    assert.ok(r.headers.get("x-node"));
    v = r.body.version;
  }
  assert.equal(v, hearing.length);

  // Verify historical versions v0, v3, v5, v7
  const v0 = await http(`api/folio/${id}?at=0`, historian);
  const v3 = await http(`api/folio/${id}?at=3`, historian);
  const v7 = await http(`api/folio/${id}?at=7`, historian);
  assert.equal(v0.body.phase, "Sealed");
  assert.equal(v3.body.readings.length, 1);
  assert.equal(v7.body.phase, "Published");
  assert.ok(
    v7.body.finding.verdict === "Affirmed" ||
      v7.body.finding.verdict === "Denied",
  );

  // Out-of-range version is rejected with 400
  const vBad = await http(`api/folio/${id}?at=99`, historian);
  assert.equal(vBad.status, 400);
});

test("28. E2E Journey 2: Idempotency returns original snapshot and rejects reused key with different meaning", async () => {
  const curator = await login("curator");
  const id = "e2e-idem";
  const openCmd = { action: "open", version: 0, key: "stable-open-key" };

  const first = await http(`api/folio/${id}`, curator, openCmd);
  assert.equal(first.status, 201);
  assert.equal(first.body.version, 1);

  // Advance folio to v2
  const auth = await http(`api/folio/${id}`, curator, {
    action: "authorise",
    test: "T4",
    version: 1,
    key: "auth-t4-key",
  });
  assert.equal(auth.status, 201);
  assert.equal(auth.body.version, 2);

  // Replay exact openCmd -> MUST return original v1 snapshot!
  const replay = await http(`api/folio/${id}`, curator, openCmd);
  assert.equal(replay.status, 201);
  assert.equal(replay.body.version, 1);
  assert.equal(replay.body.phase, "Study");

  // Reuse key with different action -> MUST return 409 Conflict!
  const conflict = await http(`api/folio/${id}`, curator, {
    action: "submit",
    version: 2,
    key: "stable-open-key",
  });
  assert.equal(conflict.status, 409);
});

test("29. E2E Journey 3: Concurrent conflicting commands at same version yield one success and one 409", async () => {
  const curator = await login("curator");
  const id = "e2e-race";
  await http(`api/folio/${id}`, curator, {
    action: "open",
    version: 0,
    key: "r0",
  });

  const [a, b] = await Promise.all([
    http(`api/folio/${id}`, curator, {
      action: "authorise",
      test: "T4",
      version: 1,
      key: "race-a",
    }),
    http(`api/folio/${id}`, curator, {
      action: "authorise",
      test: "T6",
      version: 1,
      key: "race-b",
    }),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 409]);
});

test("30. E2E Auth, Validation, and SPA Console Serving", async () => {
  // Unauthenticated access returns 401
  const unauth = await http("api/folio/citadel", "");
  assert.equal(unauth.status, 401);

  const curator = await login("curator");
  // Malformed folio name returns 400
  const badId = await http("api/folio/INVALID_NAME!", curator);
  assert.equal(badId.status, 400);

  // Unknown field rejected by ValidationPipe (400)
  const extraField = await http("api/folio/e2e-bad", curator, {
    action: "open",
    version: 0,
    key: "bad-1",
    unknownField: "nope",
  });
  assert.equal(extraField.status, 400);

  // Wrong role returns 403
  const historian = await login("historian");
  const forbidden = await http("api/folio/e2e-forbid", historian, {
    action: "open",
    version: 0,
    key: "forbid-1",
  });
  assert.equal(forbidden.status, 403);

  // Health endpoint and built React SPA
  const health = await http("health", "");
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assert.ok(health.body.model);

  const spa = await fetch(`${BASE}/`);
  assert.equal(spa.status, 200);
  const html = await spa.text();
  assert.ok(html.includes('<div id="root">'));
});
