const rows = require("../data/archive.json");
const { probability, model, analyse } = require("../dist/evidence");

const fitSet = rows.filter((r) => r.batch >= 1 && r.batch <= 75);
const devSet = rows.filter((r) => r.batch >= 76 && r.batch <= 90);
const refitSet = rows.filter((r) => r.batch >= 1 && r.batch <= 90);
const testSet = rows.filter((r) => r.batch >= 91 && r.batch <= 120);

const mean = (a) => (a.length ? a.reduce((n, v) => n + v, 0) / a.length : null);
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const clampProb = (p) => Math.min(1 - 1e-9, Math.max(1e-9, p));

const featLinear = (s) => [
  1,
  Math.min(100, Math.max(0, s.ink)) / 100,
  Math.min(100, Math.max(0, s.fibres)) / 100,
  Math.min(25, Math.max(0, s.gap)) / 25,
];
const featPoly = (s) => {
  const ink = Math.min(100, Math.max(0, s.ink)) / 100;
  const fibres = Math.min(100, Math.max(0, s.fibres)) / 100;
  const gap = Math.min(25, Math.max(0, s.gap)) / 25;
  return [1, ink, fibres, gap, ink * fibres, ink * gap, fibres * gap];
};

function fitLogistic(dataset, featFn, dim, epochs = 200, lr = 0.025, l2 = 0) {
  const w = Array(dim).fill(0);
  const predict = (s) =>
    clampProb(sigmoid(featFn(s).reduce((a, b, i) => a + b * w[i], 0)));
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const s of dataset) {
      const f = featFn(s);
      const delta = s.joined - predict(s);
      for (let i = 0; i < dim; i++) {
        const reg = i === 0 ? 0 : l2 * w[i];
        w[i] += lr * (f[i] * delta - reg);
      }
    }
  }
  return { w, predict };
}

function summary(predict, dataset = testSet) {
  const bins = Array.from({ length: 5 }, () => []);
  const obs = dataset.map((row) => {
    const p = predict(row);
    const idx = p === 1 ? 4 : Math.min(4, Math.floor(p * 5));
    bins[idx].push({ p, y: row.joined });
    return (p - row.joined) ** 2;
  });
  return {
    n: obs.length,
    brier: mean(obs),
    bands: bins.map((b, i) => ({
      range:
        i === 4
          ? "[0.8, 1.0]"
          : `[${(i / 5).toFixed(1)}, ${((i + 1) / 5).toFixed(1)})`,
      n: b.length,
      predicted: mean(b.map((s) => s.p)),
      observed: mean(b.map((s) => s.y)),
    })),
  };
}

const constantRate = mean(refitSet.map((s) => s.joined));
const linearModel = fitLogistic(refitSet, featLinear, 4, 200, 0.025, 0);
const polyModel = fitLogistic(refitSet, featPoly, 7, 200, 0.025, 1e-4);

// Verify exact agreement between evaluation procedure and running API probability()
const maxApiDiff = testSet.reduce((mx, r) => {
  const expected =
    model.kind === "poly-logistic"
      ? polyModel.predict(r)
      : linearModel.predict(r);
  return Math.max(mx, Math.abs(expected - probability(r)));
}, 0);

// Compare operational model vs constant model on opening collection
const operationalOpening = analyse([]);
const constantOpening = analyse([], {
  modelOverride: {
    version: "constant-1",
    kind: "constant",
    p: constantRate,
    w: [],
  },
});

console.log(
  JSON.stringify(
    {
      splits: {
        fit: fitSet.length,
        dev: devSet.length,
        refit: refitSet.length,
        test: testSet.length,
      },
      activeModel: { version: model.version, kind: model.kind },
      apiAgreementMaxDiff: maxApiDiff,
      finalEvaluation: {
        constant: summary(() => constantRate),
        logistic: summary(linearModel.predict),
        polyLogistic: summary(polyModel.predict),
        runningApi: summary((r) => probability(r)),
      },
      rankingComparison: {
        invariant: {
          verdictSame: operationalOpening.verdict === constantOpening.verdict,
          totalSame: operationalOpening.total === constantOpening.total,
          denialsSame: operationalOpening.negative === constantOpening.negative,
          affirmationsSame:
            operationalOpening.positive === constantOpening.positive,
          pairsSame: operationalOpening.pairs === constantOpening.pairs,
        },
        operational: {
          topKey: operationalOpening.candidates[0]?.key,
          denialWeight: operationalOpening.confidence,
          strongestDenial: operationalOpening.strongestDenial?.key,
          strongestAffirmation: operationalOpening.strongestAffirmation?.key,
          topSeamDiffs: operationalOpening.comparison?.seamDiffs.slice(0, 3),
        },
        constant: {
          topKey: constantOpening.candidates[0]?.key,
          denialWeight: constantOpening.confidence,
        },
      },
    },
    null,
    2,
  ),
);
