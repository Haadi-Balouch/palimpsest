const fs = require("node:fs");
const rows = require("../data/archive.json");

const mean = (arr) =>
  arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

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

function brierScore(dataset, predict) {
  return mean(dataset.map((s) => (predict(s) - s.joined) ** 2));
}

const fitSet = rows.filter((r) => r.batch >= 1 && r.batch <= 75);
const devSet = rows.filter((r) => r.batch >= 76 && r.batch <= 90);
const refitSet = rows.filter((r) => r.batch >= 1 && r.batch <= 90);
const testSet = rows.filter((r) => r.batch >= 91 && r.batch <= 120);

const constRate75 = mean(fitSet.map((r) => r.joined));
const logit75 = fitLogistic(fitSet, featLinear, 4, 200, 0.025, 0);
const poly75 = fitLogistic(fitSet, featPoly, 7, 200, 0.025, 1e-4);

const devComparison = {
  constant: brierScore(devSet, () => constRate75),
  logistic: brierScore(devSet, logit75.predict),
  polyLogistic: brierScore(devSet, poly75.predict),
};

// Select method with lowest dev Brier score
const selectedKind =
  devComparison.polyLogistic < devComparison.logistic
    ? "poly-logistic"
    : "logistic";

// Refit selected model on batches 1..90
const finalFit =
  selectedKind === "poly-logistic"
    ? fitLogistic(refitSet, featPoly, 7, 200, 0.025, 1e-4)
    : fitLogistic(refitSet, featLinear, 4, 200, 0.025, 0);

const finalBrier = brierScore(testSet, finalFit.predict);

const model = {
  version: selectedKind === "poly-logistic" ? "poly-logit-2" : "logit-2",
  kind: selectedKind,
  trainingInputs: {
    file: "data/archive.json",
    fitBatches: "1-75",
    devBatches: "76-90",
    refitBatches: "1-90",
    evalBatches: "91-120",
  },
  featureOrder:
    selectedKind === "poly-logistic"
      ? ["bias", "ink", "fibres", "gap", "ink*fibres", "ink*gap", "fibres*gap"]
      : ["bias", "ink", "fibres", "gap"],
  transformations: {
    ink: "clamp(ink, 0, 100) / 100",
    fibres: "clamp(fibres, 0, 100) / 100",
    gap: "clamp(gap, 0, 25) / 25",
    probabilityBounds: "[1e-9, 1 - 1e-9]",
  },
  hyperparameters: {
    epochs: 200,
    learningRate: 0.025,
    l2: selectedKind === "poly-logistic" ? 1e-4 : 0,
  },
  seed: "deterministic-order-no-rng",
  trainCommand: "npm run train",
  w: finalFit.w,
  brier: finalBrier,
  trainingRows: refitSet.length,
  devComparison,
};

fs.writeFileSync("data/model.json", JSON.stringify(model, null, 2) + "\n");
console.log(JSON.stringify(model, null, 2));
