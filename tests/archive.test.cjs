const { test } = require("node:test");
const assert = require("node:assert/strict");
const { opening, decide, view } = require("../dist/folio");
const {
  collection,
  validateCollection,
  join,
  holds,
  probability,
  enumerateCollection,
  analyse,
  remaining,
  inspect,
  diagnoseArrangement,
  recommend,
  recommendForCollection,
} = require("../dist/evidence");

// 1-4: Edge & exterior marker rules
test("1. join matches identical internal marks", () =>
  assert.ok(join("x", "x")));
test("2. join rejects mismatched internal marks", () =>
  assert.equal(join("z", "x"), false));
test("3. join accepts unknown mark at internal seam", () =>
  assert.ok(join("?", "a")));
test("4. join rejects exterior markers ^ and $ at internal seams", () => {
  assert.equal(join("^", "?"), false);
  assert.equal(join("?", "$"), false);
  assert.equal(join("^", "^"), false);
  assert.equal(join("$", "$"), false);
});

// 5: holds() for before requires same row
test("5. holds before requires fragments to share a row", () => {
  const tile = (id, reverse = false) => ({
    id,
    words: id,
    slots: [0, 1],
    marks: "ab",
    ink: 50,
    fibres: 50,
    level: 10,
    turn: false,
    reverse,
    left: "a",
    right: "b",
  });
  const rows = [
    [tile("A"), tile("Q")],
    [tile("B"), tile("W")],
  ];
  assert.equal(holds(rows, { kind: "before", a: "A", b: "Q" }), true);
  assert.equal(holds(rows, { kind: "before", a: "Q", b: "A" }), false);
  // A is in row 0, W is in row 1 -> must be FALSE even though flat index(A) < flat index(W)
  assert.equal(holds(rows, { kind: "before", a: "A", b: "W" }), false);
});

// 6-7: Seam probability and extreme valid inputs
test("6. probability stays within (0, 1) and handles extreme valid combinations", () => {
  const pMid = probability({ ink: 45, fibres: 70, gap: 8 });
  const pLow = probability({ ink: 0, fibres: 0, gap: 25 });
  const pHigh = probability({ ink: 100, fibres: 100, gap: 0 });
  assert.ok(pMid > 0 && pMid < 1);
  assert.ok(pLow >= 1e-9 && pLow < pMid);
  assert.ok(pHigh <= 1 - 1e-9 && pHigh > pMid);
});

test("7. constant model preserves counts and verdict while changing weights", () => {
  const op = analyse([]);
  const constant = analyse([], {
    modelOverride: { version: "const", kind: "constant", p: 0.43, w: [] },
  });
  assert.equal(op.verdict, constant.verdict);
  assert.equal(op.total, constant.total);
  assert.equal(op.negative, constant.negative);
  assert.equal(op.positive, constant.positive);
  assert.equal(op.pairs, constant.pairs);
  assert.notEqual(op.confidence, constant.confidence);
});

// 8: Collection validation
test("8. validateCollection rejects invalid collection dimensions", () => {
  assert.throws(() => validateCollection({ ...collection, length: 3 }));
  assert.throws(() => validateCollection({ ...collection, length: 8 }));
  assert.throws(() =>
    validateCollection({
      ...collection,
      tests: Array.from({ length: 11 }, (_, i) => ({
        id: "X" + i,
        cost: 1,
        patches: ["P" + i],
        kind: "upper",
        a: "Q",
        b: "",
      })),
    }),
  );
});

// 9: Distinct disputed boxes (2 disagreed cards in same box = 1 disputed box)
test("9. distinct disputed boxes counts boxes not individual disagreed cards", () => {
  const synth = {
    name: "Synthetic Box Test",
    length: 4,
    budget: 3,
    allowance: 1,
    fragments: [
      {
        id: "A",
        words: "At dawn",
        slots: [0],
        marks: "^a",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "B",
        words: "At dusk",
        slots: [0],
        marks: "^b",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "Q",
        words: "queen",
        slots: [1],
        marks: "ax",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "W",
        words: "warden",
        slots: [1],
        marks: "bx",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "N",
        words: "not",
        slots: [2],
        marks: "xz",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "I",
        words: "did",
        slots: [2],
        marks: "xz",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "G",
        words: "open.",
        slots: [3],
        marks: "z$",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "H",
        words: "open.",
        slots: [3],
        marks: "z$",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
    ],
    cards: [
      // Both cards in Box1 disagree when Q is in Dawn and W is in Dusk
      { box: "Box1", yes: false, kind: "upper", a: "Q", b: "" },
      { box: "Box1", yes: true, kind: "upper", a: "W", b: "" },
    ],
    tests: [
      { id: "S1", cost: 1, patches: ["P1"], kind: "same", a: "Q", b: "N" },
    ],
  };
  const worlds = enumerateCollection(synth);
  assert.ok(worlds.length > 0);
  // Every world has 2 disagreed cards in Box1, so rejected.length MUST be 1 (distinct box)
  for (const w of worlds) {
    assert.deepEqual(w.rejected, ["Box1"]);
    assert.equal(w.disagreedByBox.Box1.length, 2);
  }
});

// 10-12: Flood Depositions reconstruction, transcriptions, and diagnosis
test("10. opening Flood Depositions reports physical arrangements and distinct transcriptions", () => {
  const f = analyse([]);
  assert.equal(f.verdict, "Disputed");
  assert.ok(f.total > f.distinctTranscriptions);
  assert.equal(f.pairs, f.negative * f.positive);
  assert.ok(f.candidates.length >= 5);
  assert.ok(f.strongestDenial && f.strongestAffirmation);
  assert.ok(f.comparison.seamDiffs.length > 0);
});

test("11. inspect admits top candidate and diagnoseArrangement explains rejections", () => {
  const f = analyse([]);
  assert.ok(inspect(f.candidates[0].key, []));
  const bad = diagnoseArrangement("B+.Q+.D+.I+.O+.H+/A+.W+.E+.N+.P+.G+", []);
  assert.equal(bad.valid, false);
  assert.ok(bad.reasons.length > 0);
});

test("12. temporary allowance query changes surviving count without mutating collection", () => {
  const f0 = analyse([], { allowance: 0 });
  const f1 = analyse([], { allowance: 1 });
  assert.ok(f0.total < f1.total);
  assert.equal(collection.allowance, 1);
});

// 13-15: Minimum explanations, proofs, conflict MUS & MCS, museum label
test("13. decisive Flood finding (T4=yes, T5=no) produces minimal subset, proof, and <=90 word label", () => {
  const readings = [
    { test: "T4", answer: "yes", revision: 1 },
    { test: "T5", answer: "no", revision: 1 },
  ];
  const f = analyse(readings);
  assert.ok(f.verdict === "Affirmed" || f.verdict === "Denied");
  assert.equal(f.explanation.kind, "decisive");
  assert.ok(Array.isArray(f.explanation.minimalSubset));
  assert.ok(f.proof && f.proof.oppositeSurvivors === 0);
  const words = f.museumLabel.trim().split(/\s+/).length;
  assert.ok(words <= 90, `Museum label too long: ${words} words`);
});

test("14. conflict computes minimal inconsistent subset and minimal withdrawal", () => {
  // T4 (same N,O)=yes, T5 (same Q,O)=yes => Q with N. Add contradictory readings to force Conflict
  const readings = [
    { test: "T1", answer: "yes", revision: 1 },
    { test: "T3", answer: "yes", revision: 1 },
    { test: "T6", answer: "yes", revision: 1 }, // W upper, while T1+T3 => Q upper -> impossible since Q & W both slot 1
  ];
  const f = analyse(readings);
  assert.equal(f.verdict, "Conflict");
  assert.equal(f.confidence, null);
  assert.equal(f.explanation.kind, "conflict");
  assert.ok(f.explanation.minimalConflict.length > 0);
  assert.equal(f.explanation.repairable, true);
  assert.ok(f.explanation.minimalWithdrawal.length > 0);
});

test("15. Conflict suspends inspection planning", () => {
  const plan = recommend({
    budget: 4,
    readings: [
      { test: "T1", answer: "yes", revision: 1 },
      { test: "T3", answer: "yes", revision: 1 },
      { test: "T6", answer: "yes", revision: 1 },
    ],
  });
  assert.equal(plan.suspended, true);
  assert.equal(plan.choices.length, 0);
});

// 16-18: Resource accounting & exact DP planner verification
test("16. blank reading still consumes its patches and budget", () => {
  const before = remaining({ budget: 4, readings: [] }).map((t) => t.id);
  // T4 uses patches N1, O1; T2 shares N1
  assert.ok(before.includes("T2"));
  const afterBlank = remaining({
    budget: 3,
    readings: [{ test: "T4", answer: "blank", revision: 1 }],
  }).map((t) => t.id);
  assert.equal(afterBlank.includes("T4"), false);
  assert.equal(afterBlank.includes("T2"), false);
});

test("17. independent brute-force tree matches recommendForCollection on seeded synthetic folio", () => {
  const synth = {
    name: "Seeded Tree Verification",
    length: 4,
    budget: 3,
    allowance: 0,
    fragments: [
      {
        id: "A",
        words: "At dawn",
        slots: [0],
        marks: "^a",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "B",
        words: "At dusk",
        slots: [0],
        marks: "^b",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "Q",
        words: "queen",
        slots: [1],
        marks: "?x",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "W",
        words: "warden",
        slots: [1],
        marks: "?x",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "N",
        words: "not",
        slots: [2],
        marks: "xz",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "I",
        words: "did",
        slots: [2],
        marks: "xz",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "G",
        words: "open.",
        slots: [3],
        marks: "z$",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "H",
        words: "open.",
        slots: [3],
        marks: "z$",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
    ],
    cards: [],
    tests: [
      { id: "K1", cost: 1, patches: ["P1"], kind: "upper", a: "Q", b: "" },
      { id: "K2", cost: 1, patches: ["P2"], kind: "upper", a: "N", b: "" },
      {
        id: "K3",
        cost: 2,
        patches: ["P1", "P3"],
        kind: "same",
        a: "Q",
        b: "N",
      },
    ],
  };
  const worlds = enumerateCollection(synth);

  // Independent unmemoized brute-force decision tree solver
  function brute(pool, avail, credits, blankAvail) {
    const neg = pool.filter((w) => w.denied).length;
    const pairs = neg * (pool.length - neg);
    const opts = [
      { id: "STOP", worst: pairs, expected: pairs, expectedCost: 0 },
    ];
    if (pairs > 0) {
      for (const t of avail) {
        if (t.cost > credits) continue;
        const rest = avail.filter(
          (u) => u.id !== t.id && !u.patches.some((p) => t.patches.includes(p)),
        );
        const y = pool.filter((w) => w.answers[t.id] === "yes");
        const n = pool.filter((w) => w.answers[t.id] === "no");
        const mass = blankAvail ? 0.8 : 1.0;
        const br = [];
        if (y.length)
          br.push({
            next: y,
            p: mass * (y.length / pool.length),
            b: blankAvail,
          });
        if (n.length)
          br.push({
            next: n,
            p: mass * (n.length / pool.length),
            b: blankAvail,
          });
        if (blankAvail) br.push({ next: pool, p: 0.2, b: false });
        let worst = 0,
          expected = 0,
          expectedCost = t.cost;
        for (const x of br) {
          const best = brute(x.next, rest, credits - t.cost, x.b)[0];
          worst = Math.max(worst, best.worst);
          expected += x.p * best.expected;
          expectedCost += x.p * best.expectedCost;
        }
        opts.push({ id: t.id, worst, expected, expectedCost });
      }
    }
    opts.sort((a, b) => {
      if (a.worst !== b.worst) return a.worst - b.worst;
      if (Math.abs(a.expected - b.expected) > 1e-9)
        return a.expected - b.expected;
      if (Math.abs(a.expectedCost - b.expectedCost) > 1e-9)
        return a.expectedCost - b.expectedCost;
      if (a.id === "STOP") return -1;
      if (b.id === "STOP") return 1;
      return a.id < b.id ? -1 : 1;
    });
    return opts;
  }

  const dp = recommendForCollection({ budget: 3, readings: [] }, synth, worlds);
  const bf = brute(worlds, synth.tests, 3, true);
  assert.equal(dp.choices.length, bf.length);
  for (let i = 0; i < bf.length; i++) {
    assert.equal(dp.choices[i].id, bf[i].id);
    assert.equal(dp.choices[i].worst, bf[i].worst);
    assert.ok(Math.abs(dp.choices[i].expected - bf[i].expected) < 1e-9);
    assert.ok(Math.abs(dp.choices[i].expectedCost - bf[i].expectedCost) < 1e-9);
  }
});

test("18. exact planner beats cheapest-legal heuristic when shared patch matters", () => {
  // K1 (cost 1, patch P1) only checks G upper (irrelevant to Q vs N, removes 50% of arrangements)
  // K2 (cost 2, patch P1) checks same(Q, N) directly (settles question!)
  // Budget = 3. Cheapest-legal picks K1 first, consuming P1 and locking out K2!
  const synth = {
    name: "Shared Patch Case",
    length: 4,
    budget: 3,
    allowance: 0,
    fragments: [
      {
        id: "A",
        words: "At dawn",
        slots: [0],
        marks: "^a",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "B",
        words: "At dusk",
        slots: [0],
        marks: "^b",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "Q",
        words: "queen",
        slots: [1],
        marks: "?x",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "W",
        words: "warden",
        slots: [1],
        marks: "?x",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "N",
        words: "not",
        slots: [2],
        marks: "xz",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "I",
        words: "did",
        slots: [2],
        marks: "xz",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "G",
        words: "open.",
        slots: [3],
        marks: "z$",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
      {
        id: "H",
        words: "open.",
        slots: [3],
        marks: "z$",
        ink: 50,
        fibres: 50,
        level: 5,
        turn: false,
      },
    ],
    cards: [],
    tests: [
      { id: "K1", cost: 1, patches: ["P1"], kind: "upper", a: "G", b: "" },
      { id: "K2", cost: 2, patches: ["P1"], kind: "same", a: "Q", b: "N" },
    ],
  };
  const worlds = enumerateCollection(synth);
  const dp = recommendForCollection({ budget: 3, readings: [] }, synth, worlds);
  assert.equal(dp.preferred.id, "K2");
  assert.ok(
    dp.choices.find((c) => c.id === "K2").expected <
      dp.choices.find((c) => c.id === "K1").expected,
  );
});

// 19-26: State machine, roles, payload validation, appeals, blank limits
test("19. opening account starts Sealed at version 0 with full budget", () => {
  const s = opening();
  assert.equal(s.phase, "Sealed");
  assert.equal(s.version, 0);
  assert.equal(s.budget, collection.budget);
});

test("20. role restrictions enforced at state transition boundary", () => {
  const s0 = opening();
  assert.throws(() =>
    decide(s0, { key: "k1", version: 0, action: "open" }, "examiner"),
  );
  const s1 = decide(s0, { key: "k1", version: 0, action: "open" }, "curator");
  assert.equal(s1.phase, "Study");
  assert.throws(() =>
    decide(s1, { key: "k2", version: 1, action: "submit" }, "historian"),
  );
});

test("21. action-specific payload validation rejects extraneous fields", () => {
  const s0 = opening();
  assert.throws(() =>
    decide(
      s0,
      { key: "k1", version: 0, action: "open", reason: "extra" },
      "curator",
    ),
  );
  const s1 = decide(s0, { key: "k1", version: 0, action: "open" }, "curator");
  assert.throws(() =>
    decide(
      s1,
      { key: "k2", version: 1, action: "authorise", test: "T4", answer: "yes" },
      "curator",
    ),
  );
});

test("22. at most one blank reading may occur per folio", () => {
  let s = decide(
    opening(),
    { key: "k1", version: 0, action: "open" },
    "curator",
  );
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T6" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T6", answer: "blank" },
    "examiner",
  );
  s = decide(
    s,
    { key: "k4", version: 3, action: "authorise", test: "T7" },
    "curator",
  );
  assert.throws(() =>
    decide(
      s,
      { key: "k5", version: 4, action: "record", test: "T7", answer: "blank" },
      "examiner",
    ),
  );
});

test("23. blank reading cannot be turned into evidence by revision", () => {
  let s = decide(
    opening(),
    { key: "k1", version: 0, action: "open" },
    "curator",
  );
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T6" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T6", answer: "blank" },
    "examiner",
  );
  assert.throws(() =>
    decide(
      s,
      {
        key: "k4",
        version: 3,
        action: "revise",
        test: "T6",
        answer: "yes",
        reason: "guess",
      },
      "examiner",
    ),
  );
});

test("24. revision requires opposite answer and nonempty reason and spends 0 credits", () => {
  let s = decide(
    opening(),
    { key: "k1", version: 0, action: "open" },
    "curator",
  );
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T4" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T4", answer: "yes" },
    "examiner",
  );
  const budgetBefore = s.budget;
  // Same answer rejected
  assert.throws(() =>
    decide(
      s,
      {
        key: "k4",
        version: 3,
        action: "revise",
        test: "T4",
        answer: "yes",
        reason: "same",
      },
      "examiner",
    ),
  );
  // Empty reason rejected
  assert.throws(() =>
    decide(
      s,
      {
        key: "k4",
        version: 3,
        action: "revise",
        test: "T4",
        answer: "no",
        reason: "   ",
      },
      "examiner",
    ),
  );
  // Valid opposite revision succeeds
  const sRev = decide(
    s,
    {
      key: "k4",
      version: 3,
      action: "revise",
      test: "T4",
      answer: "no",
      reason: "Re-read image",
    },
    "examiner",
  );
  assert.equal(sRev.budget, budgetBefore);
  assert.equal(sRev.readings[0].answer, "no");
  assert.equal(sRev.readings[0].revision, 2);
});

test("25. Published folio is immutable", () => {
  let s = decide(
    opening(),
    { key: "k1", version: 0, action: "open" },
    "curator",
  );
  s = decide(s, { key: "k2", version: 1, action: "submit" }, "curator");
  s = decide(s, { key: "k3", version: 2, action: "publish" }, "historian");
  assert.equal(s.phase, "Published");
  assert.throws(() =>
    decide(s, { key: "k4", version: 3, action: "submit" }, "curator"),
  );
});

test("26. view exposes consumedPatches, remainingPatches, and modelVersion", () => {
  let s = decide(
    opening(),
    { key: "k1", version: 0, action: "open" },
    "curator",
  );
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T4" },
    "curator",
  );
  const v = view(s, "test-folio");
  assert.ok(v.consumedPatches.includes("N1"));
  assert.ok(v.consumedPatches.includes("O1"));
  assert.equal(v.remainingPatches.includes("N1"), false);
  assert.ok(v.modelVersion);
});
