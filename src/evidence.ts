import { readFileSync } from "node:fs";

export type Strip = {
  id: string;
  words: string;
  slots: number[];
  marks: string;
  ink: number;
  fibres: number;
  level: number;
  turn: boolean;
};

export type Fact = { kind: string; a: string; b: string };
export type Card = Fact & { box: string; yes: boolean };
export type Probe = Fact & { id: string; cost: number; patches: string[] };

export type Collection = {
  name: string;
  revision?: string;
  length: number;
  budget: number;
  allowance: number;
  fragments: Strip[];
  cards: Card[];
  tests: Probe[];
};

export type SeamModel = {
  version: string;
  kind?: "logistic" | "constant" | "poly-logistic";
  w: number[];
  p?: number;
  featureOrder?: string[];
  transformations?: Record<string, string>;
  brier?: number;
  trainingRows?: number;
};

export type Reading = {
  test: string;
  answer: string;
  revision: number;
  reason?: string;
};

export type Position = {
  budget: number;
  readings: Reading[];
  pending?: string;
};

const EPS = 1e-9;
const PROB_MIN = 1e-9;
const PROB_MAX = 1 - 1e-9;

const asciiCompare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const load = (name: string) =>
  JSON.parse(readFileSync("data/" + name + ".json", "utf8"));

export function validateCollection(col: Collection): void {
  if (!col || typeof col.name !== "string" || !col.name.trim())
    throw new Error("Invalid collection name");
  if (!Number.isInteger(col.length) || col.length < 4 || col.length > 7)
    throw new Error("Collection length must be an integer between 4 and 7");
  if (!Array.isArray(col.fragments) || col.fragments.length !== 2 * col.length)
    throw new Error("Fragments count must equal 2 * length");
  if (col.fragments.length > 14)
    throw new Error("At most 14 fragments are permitted");
  if (!Array.isArray(col.cards) || col.cards.length > 12)
    throw new Error("At most 12 legacy cards are permitted");
  if (!Array.isArray(col.tests) || col.tests.length > 10)
    throw new Error("At most 10 inspections are permitted");
  if (!Number.isInteger(col.budget) || col.budget < 0)
    throw new Error("Budget must be a non-negative integer");
  if (!Number.isInteger(col.allowance) || col.allowance < 0)
    throw new Error("Allowance must be a non-negative integer");

  const ids = new Set<string>();
  for (const f of col.fragments) {
    if (!f.id || ids.has(f.id))
      throw new Error(`Duplicate or empty fragment id: ${f.id}`);
    ids.add(f.id);
    if (typeof f.marks !== "string" || f.marks.length !== 2)
      throw new Error(`Fragment ${f.id} must have 2 edge marks`);
    if (
      !Array.isArray(f.slots) ||
      f.slots.some((s) => !Number.isInteger(s) || s < 0 || s >= col.length)
    )
      throw new Error(`Invalid slots for fragment ${f.id}`);
  }
  for (const req of ["A", "B", "Q", "W", "N"]) {
    if (!ids.has(req)) throw new Error(`Required fragment ${req} missing`);
  }
  const testIds = new Set<string>();
  for (const t of col.tests) {
    if (!t.id || testIds.has(t.id))
      throw new Error(`Duplicate or empty test id: ${t.id}`);
    testIds.add(t.id);
    if (!Number.isInteger(t.cost) || t.cost <= 0)
      throw new Error(`Inspection ${t.id} must have positive integer cost`);
    if (!Array.isArray(t.patches) || t.patches.length === 0)
      throw new Error(`Inspection ${t.id} must declare at least one patch`);
  }
}

export const collection: Collection = load(
  process.env.COLLECTION === "ash" ? "ash" : "flood",
);
validateCollection(collection);

export const collectionRevision =
  collection.revision ||
  (process.env.COLLECTION === "ash" ? "ash-1" : "flood-1");

export const model: SeamModel = load("model");

export function probability(
  s: { ink: number; fibres: number; gap: number },
  m: SeamModel = model,
): number {
  if (m.kind === "constant" && typeof m.p === "number") {
    return Math.min(PROB_MAX, Math.max(PROB_MIN, m.p));
  }
  const ink = Math.min(100, Math.max(0, s.ink)) / 100;
  const fibres = Math.min(100, Math.max(0, s.fibres)) / 100;
  const gap = Math.min(25, Math.max(0, s.gap)) / 25;
  const feats =
    m.kind === "poly-logistic"
      ? [1, ink, fibres, gap, ink * fibres, ink * gap, fibres * gap]
      : [1, ink, fibres, gap];
  const z = feats.reduce((n, x, i) => n + x * (m.w[i] ?? 0), 0);
  const raw = 1 / (1 + Math.exp(-z));
  return Math.min(PROB_MAX, Math.max(PROB_MIN, raw));
}

export type Tile = Strip & { reverse: boolean; left: string; right: string };
export type Rows = Tile[][];

export function holds(rows: Rows, rule: Fact): boolean {
  const aRow = rows.findIndex((row) => row.some((t) => t.id === rule.a));
  const bRow = rows.findIndex((row) => row.some((t) => t.id === rule.b));
  switch (rule.kind) {
    case "upper":
      return aRow === 0;
    case "same":
      return aRow !== -1 && aRow === bRow;
    case "turned":
      return (
        aRow !== -1 && rows[aRow].some((t) => t.id === rule.a && t.reverse)
      );
    case "before":
      if (aRow === -1 || aRow !== bRow) return false;
      return (
        rows[aRow].findIndex((t) => t.id === rule.a) <
        rows[aRow].findIndex((t) => t.id === rule.b)
      );
    default:
      return false;
  }
}

export const join = (left: string, right: string): boolean => {
  if (left === "^" || left === "$" || right === "^" || right === "$")
    return false;
  return left === "?" || right === "?" || left === right;
};

function edge(a: Tile, b: Tile, m: SeamModel = model) {
  const x = {
    ink: 100 - Math.abs(a.ink - b.ink),
    fibres: 100 - Math.abs(a.fibres - b.fibres),
    gap: Math.abs(a.level - b.level),
  };
  return { from: a.id, to: b.id, ...x, p: probability(x, m) };
}

function describe(rows: Rows, col: Collection, m: SeamModel = model) {
  const disagreedCards = col.cards.filter((c) => holds(rows, c) !== c.yes);
  const disagreedByBox: Record<string, Card[]> = {};
  for (const c of disagreedCards) {
    if (!disagreedByBox[c.box]) disagreedByBox[c.box] = [];
    disagreedByBox[c.box].push(c);
  }
  const rejected = Object.keys(disagreedByBox).sort(asciiCompare);
  const seams = rows.flatMap((row) =>
    row.slice(1).map((b, i) => edge(row[i], b, m)),
  );
  const names = rows.map((row) =>
    row.map((t) => t.id + (t.reverse ? "-" : "+")),
  );
  const key = names.map((row) => row.join(".")).join("/");
  const score = seams.reduce(
    (n, e) => n + Math.log(Math.min(PROB_MAX, Math.max(PROB_MIN, e.p))),
    0,
  );
  const denied = holds(rows, { kind: "same", a: "Q", b: "N" });
  return {
    key,
    names,
    denied,
    rejected,
    disagreedByBox,
    score,
    seams,
    lines: rows.map((r) => r.map((t) => t.words).join(" ")),
    answers: Object.fromEntries(
      col.tests.map((t) => [t.id, holds(rows, t) ? "yes" : "no"]),
    ),
  };
}

export type World = ReturnType<typeof describe> & { idx: number };

export function enumerateCollection(
  col: Collection,
  m: SeamModel = model,
): World[] {
  const out: ReturnType<typeof describe>[] = [];
  const size = col.length;
  const used = new Set<string>();
  const rows: Rows = [[], []];
  function visit(n: number) {
    if (n === 2 * size) {
      out.push(describe(rows, col, m));
      return;
    }
    const colIdx = n % size;
    const r = Math.floor(n / size);
    const line = rows[r];
    for (const s of col.fragments) {
      if (
        used.has(s.id) ||
        !s.slots.includes(colIdx) ||
        (colIdx === 0 && s.id !== (r === 0 ? "A" : "B"))
      )
        continue;
      for (const reverse of s.turn ? [false, true] : [false]) {
        const left = s.marks[reverse ? 1 : 0];
        const right = s.marks[reverse ? 0 : 1];
        if (colIdx === 0 && left !== "^") continue;
        if (colIdx === size - 1 && right !== "$") continue;
        if (colIdx > 0 && !join(line[colIdx - 1].right, left)) continue;
        if (colIdx > 0 && left === "^") continue;
        if (colIdx < size - 1 && right === "$") continue;
        line.push({ ...s, reverse, left, right });
        used.add(s.id);
        visit(n + 1);
        used.delete(s.id);
        line.pop();
      }
    }
  }
  visit(0);
  out.sort((a, b) => b.score - a.score || asciiCompare(a.key, b.key));
  return out.map((w, idx) => ({ ...w, idx }));
}

const allPhysicalWorlds = enumerateCollection(collection, model);

function baseWorlds(allowance: number = collection.allowance): World[] {
  return allPhysicalWorlds.filter((w) => w.rejected.length <= allowance);
}

export function survivors(
  readings: Reading[],
  allowance: number = collection.allowance,
  poolSource: World[] = allPhysicalWorlds,
): World[] {
  return poolSource.filter(
    (w) =>
      w.rejected.length <= allowance &&
      readings.every(
        (r) => r.answer === "blank" || w.answers[r.test] === r.answer,
      ),
  );
}

export function inspect(
  key: string,
  readings: Reading[],
  allowance: number = collection.allowance,
): World | null {
  return survivors(readings, allowance).find((w) => w.key === key) ?? null;
}

export function diagnoseArrangement(
  key: string,
  readings: Reading[],
  allowance: number = collection.allowance,
) {
  const existing = inspect(key, readings, allowance);
  if (existing)
    return { valid: true, world: existing, reasons: [] as string[] };

  const reasons: string[] = [];
  const parts = key.split("/");
  if (parts.length !== 2) {
    return {
      valid: false,
      world: null,
      reasons: ["Arrangement must contain exactly two rows separated by '/'."],
    };
  }
  const byId = new Map(collection.fragments.map((f) => [f.id, f]));
  const rows: Rows = [[], []];
  const seen = new Set<string>();

  for (let r = 0; r < 2; r++) {
    const tokens = parts[r].split(".").filter(Boolean);
    if (tokens.length !== collection.length) {
      reasons.push(
        `${r === 0 ? "Dawn" : "Dusk"} row must have ${collection.length} fragments (found ${tokens.length}).`,
      );
      continue;
    }
    for (let c = 0; c < tokens.length; c++) {
      const tok = tokens[c];
      const m = /^([A-Za-z0-9]+)([+-])$/.exec(tok);
      if (!m) {
        reasons.push(
          `Invalid token "${tok}" at ${r === 0 ? "Dawn" : "Dusk"} col ${c}.`,
        );
        continue;
      }
      const [, id, sign] = m;
      const frag = byId.get(id);
      if (!frag) {
        reasons.push(`Unknown fragment "${id}".`);
        continue;
      }
      if (seen.has(id)) reasons.push(`Fragment "${id}" used more than once.`);
      seen.add(id);
      const reverse = sign === "-";
      if (reverse && !frag.turn)
        reasons.push(`Fragment "${id}" cannot be reversed.`);
      if (!frag.slots.includes(c))
        reasons.push(`Fragment "${id}" is not permitted at column ${c}.`);
      if (c === 0 && id !== (r === 0 ? "A" : "B"))
        reasons.push(
          `Column 0 of ${r === 0 ? "Dawn" : "Dusk"} must be ${r === 0 ? "A" : "B"}.`,
        );
      const left = frag.marks[reverse ? 1 : 0];
      const right = frag.marks[reverse ? 0 : 1];
      if (c === 0 && left !== "^")
        reasons.push(
          `Exterior left edge of ${id} must carry '^' (got '${left}').`,
        );
      if (c === collection.length - 1 && right !== "$")
        reasons.push(
          `Exterior right edge of ${id} must carry '$' (got '${right}').`,
        );
      if (c > 0 && rows[r][c - 1]) {
        const prev = rows[r][c - 1];
        if (!join(prev.right, left))
          reasons.push(
            `Internal seam mismatch between ${prev.id} ('${prev.right}') and ${id} ('${left}').`,
          );
      }
      rows[r].push({ ...frag, reverse, left, right });
    }
  }

  if (reasons.length > 0) return { valid: false, world: null, reasons };

  const described = describe(rows, collection, model);
  if (described.rejected.length > allowance) {
    reasons.push(
      `Disputes ${described.rejected.length} boxes (${described.rejected.join(", ")}), exceeding allowance of ${allowance}.`,
    );
  }
  for (const r of readings) {
    if (r.answer !== "blank" && described.answers[r.test] !== r.answer) {
      reasons.push(
        `Contradicts modern inspection ${r.test} (recorded ${r.answer}, arrangement gives ${described.answers[r.test]}).`,
      );
    }
  }
  return { valid: false, world: null, reasons };
}

function counts(pool: World[]) {
  const negative = pool.filter((w) => w.denied).length;
  const positive = pool.length - negative;
  return { negative, positive, pairs: negative * positive };
}

function* combinationsOfSize<T>(items: T[], k: number): Generator<T[]> {
  if (k === 0) {
    yield [];
    return;
  }
  const n = items.length;
  if (k > n) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  while (true) {
    yield idx.map((i) => items[i]);
    let pos = k - 1;
    while (pos >= 0 && idx[pos] === n - k + pos) pos--;
    if (pos < 0) break;
    idx[pos]++;
    for (let j = pos + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
}

function computeExplanations(
  readings: Reading[],
  verdict: string,
  allowance: number,
  poolSource: World[] = allPhysicalWorlds,
) {
  const nonBlank = readings
    .filter((r) => r.answer !== "blank")
    .slice()
    .sort((a, b) => asciiCompare(a.test, b.test));
  const base = poolSource.filter((w) => w.rejected.length <= allowance);

  const filterBySubset = (sub: Reading[]) =>
    base.filter((w) => sub.every((r) => w.answers[r.test] === r.answer));

  if (verdict === "Affirmed" || verdict === "Denied") {
    let checkedSmaller = 0;
    for (let k = 0; k <= nonBlank.length; k++) {
      let checkedAtK = 0;
      for (const sub of combinationsOfSize(nonBlank, k)) {
        checkedAtK++;
        const p = filterBySubset(sub);
        if (!p.length) continue;
        const c = counts(p);
        const v = !c.negative
          ? "Affirmed"
          : !c.positive
            ? "Denied"
            : "Disputed";
        if (v === verdict) {
          return {
            kind: "decisive" as const,
            minimalSubset: sub.map((r) => r.test),
            size: k,
            smallerSubsetsTested: checkedSmaller,
            totalNonBlank: nonBlank.length,
          };
        }
      }
      checkedSmaller += checkedAtK;
    }
  }

  if (verdict === "Conflict") {
    let minimalConflict: string[] = [];
    let conflictSmallerTested = 0;
    outerConflict: for (let k = 0; k <= nonBlank.length; k++) {
      let checkedAtK = 0;
      for (const sub of combinationsOfSize(nonBlank, k)) {
        checkedAtK++;
        if (filterBySubset(sub).length === 0) {
          minimalConflict = sub.map((r) => r.test);
          break outerConflict;
        }
      }
      conflictSmallerTested += checkedAtK;
    }

    let repairable = base.length > 0;
    let minimalWithdrawal: string[] = [];
    let withdrawalSmallerTested = 0;
    if (repairable) {
      outerWithdraw: for (let k = 1; k <= nonBlank.length; k++) {
        let checkedAtK = 0;
        for (const withdraw of combinationsOfSize(nonBlank, k)) {
          checkedAtK++;
          const wSet = new Set(withdraw.map((r) => r.test));
          const kept = nonBlank.filter((r) => !wSet.has(r.test));
          if (filterBySubset(kept).length > 0) {
            minimalWithdrawal = withdraw.map((r) => r.test);
            break outerWithdraw;
          }
        }
        withdrawalSmallerTested += checkedAtK;
      }
    }

    return {
      kind: "conflict" as const,
      minimalConflict,
      conflictSmallerSubsetsTested: conflictSmallerTested,
      repairable,
      minimalWithdrawal,
      withdrawalSmallerSubsetsTested: withdrawalSmallerTested,
      reason: repairable
        ? "Minimal inconsistent subset identifies the smallest self-contradicting group of readings; minimal withdrawal identifies the smallest set whose removal restores consistency."
        : "Opening evidence alone is inconsistent; no withdrawal of modern readings can repair it.",
      totalNonBlank: nonBlank.length,
    };
  }

  return {
    kind: "disputed" as const,
    minimalSubset: null,
    totalNonBlank: nonBlank.length,
  };
}

function buildMuseumLabel(
  verdict: string,
  readings: Reading[],
  explanation: ReturnType<typeof computeExplanations>,
  pool: World[],
): string {
  const active = readings
    .filter((r) => r.answer !== "blank")
    .map((r) => `${r.test}=${r.answer}`)
    .join(", ");
  if (verdict === "Denied") {
    const cite =
      explanation.kind === "decisive" && explanation.minimalSubset.length > 0
        ? `supported by ${explanation.minimalSubset.join(", ")}`
        : "forced by physical joins and legacy catalogues alone";
    return `Archival Finding (Denied): Every admissible reconstruction of the depositions places "not" with Queen Saira (${cite}). The surviving texts record a denial of the order. This finding reports only what the reconstructed documents state, not a historical verdict on the queen's actual conduct.`;
  }
  if (verdict === "Affirmed") {
    const cite =
      explanation.kind === "decisive" && explanation.minimalSubset.length > 0
        ? `supported by ${explanation.minimalSubset.join(", ")}`
        : "forced by physical joins and legacy catalogues alone";
    return `Archival Finding (Affirmed): Every admissible reconstruction separates "not" from Queen Saira (${cite}). The surviving texts record an affirmation of the order. This finding reports only what the reconstructed documents state, not a historical verdict on the queen's actual conduct.`;
  }
  if (verdict === "Disputed") {
    const dLine = pool.find((w) => w.denied)?.lines.join(" / ") || "";
    const aLine = pool.find((w) => !w.denied)?.lines.join(" / ") || "";
    return `Archival Finding (Disputed): Both readings remain admissible under current evidence (${active || "opening archive"}). Opposing witnesses survive (denial vs. affirmation). No categorical inscription naming Queen Saira can be defended from the text alone, and textual ambiguity is distinct from historical conduct.`;
  }
  return `Archival Finding (Conflict): No admissible reconstruction survives under active readings (${active || "opening archive"}). Conflicting evidence suspends any categorical inscription. This records an unresolved archival contradiction rather than a historical verdict on Queen Saira's conduct.`;
}

function compareWitnesses(a: World, b: World) {
  const changedPositions: { row: string; col: number; a: string; b: string }[] =
    [];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < a.names[r].length; c++) {
      if (a.names[r][c] !== b.names[r][c]) {
        changedPositions.push({
          row: r === 0 ? "Dawn" : "Dusk",
          col: c,
          a: a.names[r][c],
          b: b.names[r][c],
        });
      }
    }
  }
  const seamDiffs = a.seams
    .map((se, i) => ({
      index: i,
      aSeam: `${se.from}->${se.to}`,
      bSeam: `${b.seams[i].from}->${b.seams[i].to}`,
      aLogP: Math.log(se.p),
      bLogP: Math.log(b.seams[i].p),
      delta: Math.log(se.p) - Math.log(b.seams[i].p),
    }))
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  return { changedPositions, seamDiffs };
}

export function analyse(
  readings: Reading[],
  options?: {
    allowance?: number;
    modelOverride?: SeamModel;
    folioId?: string;
    version?: number;
  },
) {
  const allowance = options?.allowance ?? collection.allowance;
  const activeModel = options?.modelOverride ?? model;
  const poolSource = options?.modelOverride
    ? enumerateCollection(collection, activeModel)
    : allPhysicalWorlds;
  const pool = survivors(readings, allowance, poolSource);
  const { negative, positive, pairs } = counts(pool);
  const distinctTranscriptions = new Set(pool.map((w) => w.lines.join("\n")))
    .size;
  const verdict = !pool.length
    ? "Conflict"
    : !negative
      ? "Affirmed"
      : !positive
        ? "Denied"
        : "Disputed";
  const maxScore = pool[0]?.score ?? 0;
  const weights = pool.map((w) => Math.exp(w.score - maxScore));
  const mass = weights.reduce((a, b) => a + b, 0);
  const sample = pool.slice(0, 12);

  const strongestDenial = pool.find((w) => w.denied) ?? null;
  const strongestAffirmation = pool.find((w) => !w.denied) ?? null;
  const contrastWorld = pool.find((w) => w.denied !== pool[0]?.denied) ?? null;
  const comparison =
    strongestDenial && strongestAffirmation
      ? compareWitnesses(strongestDenial, strongestAffirmation)
      : null;

  const explanation = computeExplanations(
    readings,
    verdict,
    allowance,
    poolSource,
  );
  const museumLabel = buildMuseumLabel(verdict, readings, explanation, pool);

  const proof =
    verdict === "Affirmed" || verdict === "Denied"
      ? {
          verdict,
          oppositeClaim: verdict === "Affirmed" ? "Denied" : "Affirmed",
          supportingKey: pool[0].key,
          oppositeSurvivors: 0,
          totalPhysicalChecked: poolSource.filter(
            (w) => w.rejected.length <= allowance,
          ).length,
          activeNonBlankReadings: readings.filter((r) => r.answer !== "blank"),
          minimalSubset:
            explanation.kind === "decisive" ? explanation.minimalSubset : [],
        }
      : null;

  return {
    verdict,
    negative,
    positive,
    pairs,
    total: pool.length,
    distinctTranscriptions,
    allowance,
    modelVersion: activeModel.version,
    collectionName: collection.name,
    collectionRevision,
    folioId: options?.folioId,
    version: options?.version,
    confidence: mass
      ? weights.filter((_, i) => pool[i].denied).reduce((a, b) => a + b, 0) /
        mass
      : null,
    candidates: sample.map(
      ({ key, score, denied, lines, names, rejected, disagreedByBox }, i) => ({
        key,
        score,
        weight: mass ? weights[i] / mass : 0,
        denied,
        lines,
        names,
        rejected,
        disagreedByBox,
      }),
    ),
    contrast: contrastWorld?.key,
    strongestDenial: strongestDenial
      ? {
          key: strongestDenial.key,
          score: strongestDenial.score,
          lines: strongestDenial.lines,
          seams: strongestDenial.seams,
        }
      : null,
    strongestAffirmation: strongestAffirmation
      ? {
          key: strongestAffirmation.key,
          score: strongestAffirmation.score,
          lines: strongestAffirmation.lines,
          seams: strongestAffirmation.seams,
        }
      : null,
    comparison,
    explanation,
    proof,
    museumLabel,
  };
}

export function remaining(s: Position, col: Collection = collection): Probe[] {
  const consumedIds = new Set(s.readings.map((r) => r.test));
  if (s.pending) consumedIds.add(s.pending);
  const consumedPatches = new Set(
    col.tests.filter((t) => consumedIds.has(t.id)).flatMap((t) => t.patches),
  );
  return col.tests.filter(
    (t) =>
      t.cost <= s.budget &&
      !consumedIds.has(t.id) &&
      !t.patches.some((p) => consumedPatches.has(p)),
  );
}

export type PlanBranch = {
  answer: string;
  size: number;
  prob: number;
  pairs: number;
  worst: number;
  expected: number;
  expectedCost: number;
  budgetAfter: number;
  blankAfter: boolean;
  nextDecision: string;
  nextChoices?: PlanChoice[];
};

export type PlanChoice = {
  id: string;
  cost: number;
  worst: number;
  expected: number;
  mean: number;
  expectedCost: number;
  branches: PlanBranch[];
};

function compareChoices(
  a: { id: string; worst: number; expected: number; expectedCost: number },
  b: { id: string; worst: number; expected: number; expectedCost: number },
): number {
  if (a.worst !== b.worst) return a.worst - b.worst;
  if (Math.abs(a.expected - b.expected) > EPS) return a.expected - b.expected;
  if (Math.abs(a.expectedCost - b.expectedCost) > EPS)
    return a.expectedCost - b.expectedCost;
  if (a.id === "STOP" && b.id !== "STOP") return -1;
  if (b.id === "STOP" && a.id !== "STOP") return 1;
  return asciiCompare(a.id, b.id);
}

export function recommendForCollection(
  s: Position,
  col: Collection = collection,
  poolSource: World[] = allPhysicalWorlds,
) {
  const pool = survivors(s.readings, col.allowance, poolSource);
  if (pool.length === 0) {
    return {
      suspended: true,
      reason: "Conflict suspends planning until the evidence is reviewed.",
      preferred: null,
      choices: [] as PlanChoice[],
      states: 0,
      blankAvailable: !s.readings.some((r) => r.answer === "blank"),
      budget: s.budget,
    };
  }

  const testIndex = new Map(col.tests.map((t, i) => [t.id, i]));
  const memo = new Map<
    string,
    { id: string; worst: number; expected: number; expectedCost: number }
  >();

  function poolKey(p: World[]): string {
    let mask = 0n;
    for (const w of p) mask |= 1n << BigInt(w.idx);
    return mask.toString(36);
  }

  function testsMask(ts: Probe[]): number {
    let m = 0;
    for (const t of ts) m |= 1 << testIndex.get(t.id)!;
    return m;
  }

  function evaluateCandidates(
    curPool: World[],
    avail: Probe[],
    credits: number,
    blankAvail: boolean,
    expandDepth: number,
  ): PlanChoice[] {
    const { pairs } = counts(curPool);
    const stopChoice: PlanChoice = {
      id: "STOP",
      cost: 0,
      worst: pairs,
      expected: pairs,
      mean: pairs,
      expectedCost: 0,
      branches: [],
    };
    const choices: PlanChoice[] = [stopChoice];
    if (pairs === 0) return choices;

    for (const t of avail) {
      if (t.cost > credits) continue;
      const rest = avail.filter(
        (u) => u.id !== t.id && !u.patches.some((p) => t.patches.includes(p)),
      );
      const yesPool = curPool.filter((w) => w.answers[t.id] === "yes");
      const noPool = curPool.filter((w) => w.answers[t.id] === "no");
      const rawBranches: { answer: string; next: World[]; prob: number }[] = [];
      const nonBlankMass = blankAvail ? 0.8 : 1.0;

      if (yesPool.length > 0) {
        rawBranches.push({
          answer: "yes",
          next: yesPool,
          prob: nonBlankMass * (yesPool.length / curPool.length),
        });
      }
      if (noPool.length > 0) {
        rawBranches.push({
          answer: "no",
          next: noPool,
          prob: nonBlankMass * (noPool.length / curPool.length),
        });
      }
      if (blankAvail) {
        rawBranches.push({
          answer: "blank",
          next: curPool,
          prob: 0.2,
        });
      }

      const branches: PlanBranch[] = [];
      let worst = 0;
      let expected = 0;
      let expectedCost = t.cost;

      for (const b of rawBranches) {
        const nextBlank = blankAvail && b.answer !== "blank";
        const nextCredits = credits - t.cost;
        const bestChild = solveBest(b.next, rest, nextCredits, nextBlank);
        if (bestChild.worst > worst) worst = bestChild.worst;
        expected += b.prob * bestChild.expected;
        expectedCost += b.prob * bestChild.expectedCost;

        const branchObj: PlanBranch = {
          answer: b.answer,
          size: b.next.length,
          prob: b.prob,
          pairs: counts(b.next).pairs,
          worst: bestChild.worst,
          expected: bestChild.expected,
          expectedCost: bestChild.expectedCost,
          budgetAfter: nextCredits,
          blankAfter: nextBlank,
          nextDecision: bestChild.id,
        };
        if (expandDepth > 0 && counts(b.next).pairs > 0) {
          branchObj.nextChoices = evaluateCandidates(
            b.next,
            rest,
            nextCredits,
            nextBlank,
            expandDepth - 1,
          );
        }
        branches.push(branchObj);
      }

      choices.push({
        id: t.id,
        cost: t.cost,
        worst,
        expected,
        mean: expected,
        expectedCost,
        branches,
      });
    }

    choices.sort(compareChoices);
    return choices;
  }

  function solveBest(
    curPool: World[],
    avail: Probe[],
    credits: number,
    blankAvail: boolean,
  ) {
    const { pairs } = counts(curPool);
    if (pairs === 0) {
      return { id: "STOP", worst: 0, expected: 0, expectedCost: 0 };
    }
    const affordable = avail.filter((t) => t.cost <= credits);
    if (affordable.length === 0) {
      return { id: "STOP", worst: pairs, expected: pairs, expectedCost: 0 };
    }
    const key = `${poolKey(curPool)}|${credits}|${testsMask(affordable)}|${blankAvail ? 1 : 0}`;
    const hit = memo.get(key);
    if (hit) return hit;

    const best = evaluateCandidates(
      curPool,
      affordable,
      credits,
      blankAvail,
      0,
    )[0];
    const compact = {
      id: best.id,
      worst: best.worst,
      expected: best.expected,
      expectedCost: best.expectedCost,
    };
    memo.set(key, compact);
    return compact;
  }

  const avail = remaining(s, col);
  const blankAvailable = !s.readings.some((r) => r.answer === "blank");
  const choices = evaluateCandidates(pool, avail, s.budget, blankAvailable, 2);

  return {
    suspended: false,
    preferred: choices[0] ?? null,
    choices,
    states: memo.size,
    blankAvailable,
    budget: s.budget,
  };
}

export function recommend(s: Position) {
  return recommendForCollection(s, collection, allPhysicalWorlds);
}
