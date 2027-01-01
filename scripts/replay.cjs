const fs = require("node:fs");
const { opening, view, decide } = require("../dist/folio");

const file = process.argv[2];
const atArg = process.argv[3];
const compareIdx = process.argv.indexOf("--compare");
const compareFile = compareIdx !== -1 ? process.argv[compareIdx + 1] : null;

const events = JSON.parse(fs.readFileSync(file, "utf8"));
const at =
  atArg !== undefined && !atArg.startsWith("--")
    ? Number(atArg)
    : events.length;

if (!Number.isInteger(at) || at < 0 || at > events.length)
  throw Error("Unknown decision");

let state = opening();
let earliestDivergence = null;
for (const e of events.slice(0, at)) {
  if (e.version !== state.version + 1) throw Error("Unexpected order");
  state = decide(state, e.command, e.actor);
  if (
    e.snapshot &&
    earliestDivergence === null &&
    (e.snapshot.phase !== state.phase ||
      e.snapshot.budget !== state.budget ||
      JSON.stringify(e.snapshot.readings) !== JSON.stringify(state.readings))
  ) {
    earliestDivergence = {
      version: e.version,
      expectedPhase: state.phase,
      recordedPhase: e.snapshot.phase,
    };
  }
}

const result = view(state, events[0]?.folio);
if (compareFile) {
  const published = JSON.parse(fs.readFileSync(compareFile, "utf8"));
  const agrees =
    published.phase === result.phase &&
    published.version === result.version &&
    published.finding?.verdict === result.finding.verdict &&
    published.finding?.total === result.finding.total;
  console.log(
    JSON.stringify(
      {
        agrees,
        earliestDivergence,
        replayedVersion: result.version,
        replayedVerdict: result.finding.verdict,
      },
      null,
      2,
    ),
  );
  if (!agrees || earliestDivergence) process.exitCode = 1;
} else {
  console.log(
    JSON.stringify({ ...result, earliestDivergence }, null, 2),
  );
}
