const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { execFileSync } = require("node:child_process");

async function waitHealth(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((res) => setTimeout(res, 150));
  }
  throw new Error("Server failed to start on " + port);
}

async function runRehearsal(collectionName, commandsFile, folioName, port) {
  fs.mkdirSync("exports", { recursive: true });
  const dbFile = `exports/rehearsal-${collectionName}.sqlite`;
  try {
    fs.unlinkSync(dbFile);
  } catch {}

  const srv = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      COLLECTION: collectionName,
      DB_FILE: dbFile,
    },
    stdio: "ignore",
  });

  try {
    const health = await waitHealth(port);
    const base = `http://127.0.0.1:${port}`;
    const req = async (p, tok, body) => {
      const r = await fetch(`${base}/${p}`, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const j = await r.json();
      if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j)}`);
      return j;
    };
    const login = async (name) =>
      (await req("login", "", { name, password: `${name}-local` })).token;
    const tokens = {
      curator: await login("curator"),
      examiner: await login("examiner"),
      historian: await login("historian"),
    };

    const cmds = JSON.parse(fs.readFileSync(commandsFile, "utf8"));
    const snapshots = [];
    const s0 = await req(`api/folio/${folioName}`, tokens.curator);
    const t0 = performance.now();
    const p0 = await req(`api/folio/${folioName}/plan`, tokens.curator);
    const plan0Ms = Number((performance.now() - t0).toFixed(2));
    snapshots.push({ version: 0, state: s0, plan: p0, planMs: plan0Ms });

    let cur = s0;
    for (const cmd of cmds) {
      const role =
        cmd.action === "record" || cmd.action === "revise"
          ? "examiner"
          : cmd.action === "publish"
            ? "historian"
            : "curator";
      cur = await req(`api/folio/${folioName}`, tokens[role], {
        ...cmd,
        version: cur.version,
        key: `${folioName}-v${cur.version}-${cmd.action}`,
      });
      let plan = null;
      if (cur.phase === "Study") {
        plan = await req(`api/folio/${folioName}/plan`, tokens.curator);
      }
      snapshots.push({ version: cur.version, action: cmd, state: cur, plan });
    }

    const events = await req(`api/folio/${folioName}/events`, tokens.historian);
    const exportPath = `exports/${folioName}.json`;
    fs.writeFileSync(exportPath, JSON.stringify(events, null, 2));

    // Verify replay script
    const replayOut = execFileSync(
      process.execPath,
      ["scripts/replay.cjs", exportPath],
      {
        env: { ...process.env, COLLECTION: collectionName },
        encoding: "utf8",
      },
    );
    const replayed = JSON.parse(replayOut);
    return { health, snapshots, eventsCount: events.length, replayed };
  } finally {
    srv.kill();
    try {
      fs.unlinkSync(dbFile);
    } catch {}
  }
}

(async () => {
  const flood = await runRehearsal(
    "flood",
    "data/hearing.json",
    "hearing",
    3461,
  );
  const ash = await runRehearsal("ash", "data/appeal.json", "appeal", 3462);

  // Also compute blank counterfactuals on Flood
  const { analyse, recommend } = require("../dist/evidence");
  const floodBlankT4 = {
    analysis: analyse([{ test: "T4", answer: "blank", revision: 1 }]),
    plan: recommend({
      budget: 3,
      readings: [{ test: "T4", answer: "blank", revision: 1 }],
    }),
  };
  const floodT4YesT5Blank = {
    analysis: analyse([
      { test: "T4", answer: "yes", revision: 1 },
      { test: "T5", answer: "blank", revision: 1 },
    ]),
    plan: recommend({
      budget: 1,
      readings: [
        { test: "T4", answer: "yes", revision: 1 },
        { test: "T5", answer: "blank", revision: 1 },
      ],
    }),
  };

  const summary = {
    flood: {
      v0: {
        verdict: flood.snapshots[0].state.finding.verdict,
        total: flood.snapshots[0].state.finding.total,
        transcriptions: flood.snapshots[0].state.finding.distinctTranscriptions,
        denials: flood.snapshots[0].state.finding.negative,
        affirmations: flood.snapshots[0].state.finding.positive,
        pairs: flood.snapshots[0].state.finding.pairs,
        denialWeight: flood.snapshots[0].state.finding.confidence,
        topKey: flood.snapshots[0].state.finding.candidates[0]?.key,
        preferredPlan: flood.snapshots[0].plan?.preferred?.id,
        preferredMetrics: {
          worst: flood.snapshots[0].plan?.preferred?.worst,
          expected: flood.snapshots[0].plan?.preferred?.expected,
          expectedCost: flood.snapshots[0].plan?.preferred?.expectedCost,
        },
        planStates: flood.snapshots[0].plan?.states,
        planMs: flood.snapshots[0].planMs,
        remainingPatches: flood.snapshots[0].state.remainingPatches,
      },
      v3_after_T4_yes: {
        verdict: flood.snapshots[3].state.finding.verdict,
        total: flood.snapshots[3].state.finding.total,
        transcriptions: flood.snapshots[3].state.finding.distinctTranscriptions,
        denials: flood.snapshots[3].state.finding.negative,
        affirmations: flood.snapshots[3].state.finding.positive,
        pairs: flood.snapshots[3].state.finding.pairs,
        denialWeight: flood.snapshots[3].state.finding.confidence,
        preferredPlan: flood.snapshots[3].plan?.preferred?.id,
        budget: flood.snapshots[3].state.budget,
        remainingPatches: flood.snapshots[3].state.remainingPatches,
      },
      v5_after_T5_no: {
        verdict: flood.snapshots[5].state.finding.verdict,
        total: flood.snapshots[5].state.finding.total,
        transcriptions: flood.snapshots[5].state.finding.distinctTranscriptions,
        denials: flood.snapshots[5].state.finding.negative,
        affirmations: flood.snapshots[5].state.finding.positive,
        pairs: flood.snapshots[5].state.finding.pairs,
        denialWeight: flood.snapshots[5].state.finding.confidence,
        explanation: flood.snapshots[5].state.finding.explanation,
        museumLabel: flood.snapshots[5].state.finding.museumLabel,
        budget: flood.snapshots[5].state.budget,
        remainingPatches: flood.snapshots[5].state.remainingPatches,
      },
      v7_published: {
        phase: flood.snapshots[7].state.phase,
        verdict: flood.snapshots[7].state.finding.verdict,
        replayAgrees:
          flood.replayed.phase === flood.snapshots[7].state.phase &&
          flood.replayed.finding.verdict ===
            flood.snapshots[7].state.finding.verdict &&
          flood.replayed.earliestDivergence === null,
      },
      blankCounterfactuals: {
        ifT4Blank: {
          verdict: floodBlankT4.analysis.verdict,
          pairs: floodBlankT4.analysis.pairs,
          preferredNext: floodBlankT4.plan.preferred?.id,
          worst: floodBlankT4.plan.preferred?.worst,
        },
        ifT5BlankAfterT4Yes: {
          verdict: floodT4YesT5Blank.analysis.verdict,
          pairs: floodT4YesT5Blank.analysis.pairs,
          preferredNext: floodT4YesT5Blank.plan.preferred?.id,
          worst: floodT4YesT5Blank.plan.preferred?.worst,
        },
      },
    },
    ash: {
      v0: {
        verdict: ash.snapshots[0].state.finding.verdict,
        total: ash.snapshots[0].state.finding.total,
        denials: ash.snapshots[0].state.finding.negative,
        affirmations: ash.snapshots[0].state.finding.positive,
        pairs: ash.snapshots[0].state.finding.pairs,
      },
      v7_before_revision: {
        phase: ash.snapshots[7].state.phase,
        budget: ash.snapshots[7].state.budget,
        verdict: ash.snapshots[7].state.finding.verdict,
        total: ash.snapshots[7].state.finding.total,
        explanation: ash.snapshots[7].state.finding.explanation,
        available: ash.snapshots[7].state.available,
        museumLabel: ash.snapshots[7].state.finding.museumLabel,
      },
      v8_after_revision: {
        phase: ash.snapshots[8].state.phase,
        budget: ash.snapshots[8].state.budget,
        verdict: ash.snapshots[8].state.finding.verdict,
        total: ash.snapshots[8].state.finding.total,
        denials: ash.snapshots[8].state.finding.negative,
        affirmations: ash.snapshots[8].state.finding.positive,
        explanation: ash.snapshots[8].state.finding.explanation,
        museumLabel: ash.snapshots[8].state.finding.museumLabel,
      },
      v10_published: {
        phase: ash.snapshots[10].state.phase,
        verdict: ash.snapshots[10].state.finding.verdict,
        replayAgrees:
          ash.replayed.phase === ash.snapshots[10].state.phase &&
          ash.replayed.finding.verdict ===
            ash.snapshots[10].state.finding.verdict &&
          ash.replayed.earliestDivergence === null,
      },
    },
  };

  fs.writeFileSync(
    "exports/rehearsal-evidence.json",
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify(summary, null, 2));
})();
