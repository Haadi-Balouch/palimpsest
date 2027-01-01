import React, {
  useState,
  useEffect,
  useMemo,
  createContext,
  useContext,
} from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Routes,
  Route,
  NavLink,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { Provider, useSelector, useDispatch } from "react-redux";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import "bootstrap/dist/css/bootstrap.min.css";
import "./style.css";

const api = async (path, body) => {
  let r;
  try {
    r = await fetch("/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(sessionStorage.token
          ? { Authorization: "Bearer " + sessionStorage.token }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error("Disconnected from archive server");
    err.kind = "disconnected";
    throw err;
  }
  let data = {};
  try {
    data = await r.json();
  } catch {
    data = { message: r.statusText };
  }
  if (!r.ok) {
    const msg = Array.isArray(data.message)
      ? data.message.join("; ")
      : data.message || r.statusText;
    const err = new Error(msg);
    err.status = r.status;
    err.kind = r.status === 401 ? "expired" : "rejected";
    throw err;
  }
  return data;
};

const selectionSlice = createSlice({
  name: "selection",
  initialState: { pinned: [], inspectedFragment: null },
  reducers: {
    setPinned: (state, { payload }) => {
      state.pinned = payload;
    },
    inspectFragment: (state, { payload }) => {
      state.inspectedFragment = payload;
    },
    reset: (state) => {
      state.pinned = [];
      state.inspectedFragment = null;
    },
  },
});

const store = configureStore({ reducer: selectionSlice.reducer });
const Folio = createContext(null);
const pct = (n) => (100 * n).toFixed(1) + "%";

const fact = (r) =>
  r.kind === "upper"
    ? `${r.a} in Dawn`
    : r.kind === "turned"
      ? `${r.a} turned`
      : `${r.a} ${r.kind === "same" ? "with" : "precedes"} ${r.b}`;

function useFolio(id, onExpired) {
  const [folio, set] = useState(null);
  const [error, fail] = useState("");
  const [connState, setConnState] = useState("accepted");

  const refresh = () =>
    api("api/folio/" + id)
      .then((s) => {
        set(s);
        fail("");
        setConnState(s.pending ? "pending" : "accepted");
      })
      .catch((e) => {
        fail(e.message);
        if (e.kind === "expired") {
          setConnState("expired-session");
          onExpired?.();
        } else if (e.kind === "disconnected") {
          setConnState("disconnected");
        } else {
          setConnState("rejected");
        }
      });

  useEffect(() => {
    set(null);
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [id]);

  return { folio, error, connState, setConnState, refresh, set };
}

function Login({ enter }) {
  const [name, user] = useState("curator");
  const [password, pass] = useState("");
  const [error, msg] = useState("");
  const location = useLocation();
  const navigate = useNavigate();

  async function login(e) {
    e.preventDefault();
    try {
      const info = await api("login", { name, password });
      sessionStorage.token = info.token;
      sessionStorage.role = info.role;
      const dest =
        sessionStorage.intendedPath ||
        (location.pathname !== "/" ? location.pathname + location.search : "/");
      sessionStorage.removeItem("intendedPath");
      enter(info.role);
      navigate(dest, { replace: true });
    } catch (x) {
      msg(x.message);
    }
  }

  return (
    <main className="container auth">
      <small>ROYAL ARCHIVE / THE TWO DEPOSITIONS</small>
      <h1>Palimpsest</h1>
      <p>One word survives. Which account did it belong to?</p>
      <form onSubmit={login}>
        <label>
          Console
          <select value={name} onChange={(e) => user(e.target.value)}>
            {["curator", "examiner", "historian"].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Password
          <input
            required
            type="password"
            value={password}
            onChange={(e) => pass(e.target.value)}
          />
        </label>
        <button type="submit">Sign in</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}

function Finding({ f }) {
  return (
    <section className="metrics" aria-label="Archive finding summary">
      <div>
        <small>Archive finding</small>
        <strong>{f.verdict}</strong>
      </div>
      <div>
        <small>Physical / Transcriptions</small>
        <strong>
          {f.total} / {f.distinctTranscriptions ?? "—"}
        </strong>
      </div>
      <div>
        <small>Denied / Affirmed / Pairs</small>
        <strong>
          {f.negative} / {f.positive} / {f.pairs}
        </strong>
      </div>
      <div>
        <small>Weight for denial</small>
        <strong>{f.confidence == null ? "—" : pct(f.confidence)}</strong>
      </div>
    </section>
  );
}

function Witness({ code, compareTo }) {
  const { s, c, path, run } = useContext(Folio);
  const dispatch = useDispatch();
  const [item, show] = useState(null);
  const [other, showOther] = useState(null);

  useEffect(() => {
    if (!code) {
      show(null);
      return;
    }
    run(async () => {
      const res = await api(path + "/check", { key: code });
      show(res.valid ? res : null);
    });
  }, [code, s.version]);

  useEffect(() => {
    if (!compareTo || compareTo === code) {
      showOther(null);
      return;
    }
    api(path + "/check", { key: compareTo })
      .then((res) => showOther(res.valid ? res : null))
      .catch(() => showOther(null));
  }, [compareTo, code, s.version]);

  if (!item) return null;

  const fragById = Object.fromEntries(c.fragments.map((f) => [f.id, f]));

  return (
    <div className="paper">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <span className="badge-tag">
          {item.denied ? "[DENIAL] Queen with NOT" : "[AFFIRMATION] Queen apart from NOT"}
        </span>
        <small>
          Key: <code>{item.key}</code>
        </small>
      </div>
      {item.lines.map((text, rowIdx) => (
        <div key={rowIdx} className="mb-2">
          <small>
            {rowIdx ? "Dusk" : "Dawn"} · {item.names[rowIdx].join("  ")}
          </small>
          <div className="strip-row" role="list" aria-label={rowIdx ? "Dusk row" : "Dawn row"}>
            {item.names[rowIdx].map((tok, colIdx) => {
              const id = tok.slice(0, -1);
              const frag = fragById[id];
              const diff = other && other.names[rowIdx]?.[colIdx] !== tok;
              return (
                <button
                  type="button"
                  key={colIdx}
                  className={"strip-chip" + (diff ? " strip-diff" : "")}
                  onClick={() => dispatch(selectionSlice.actions.inspectFragment(id))}
                  title={`Inspect fragment ${id}`}
                >
                  <small>
                    {tok} {diff ? "[DIFF]" : ""}
                  </small>
                  <span>{frag?.words || id}</span>
                </button>
              );
            })}
          </div>
          <p className="sentence-text">{text}</p>
        </div>
      ))}
      <details>
        <summary>
          Seam record / score {item.score.toFixed(4)} / disputed boxes:{" "}
          {item.rejected.length}
        </summary>
        {item.rejected.length === 0 ? (
          <p>Agrees with all legacy boxes.</p>
        ) : (
          <div>
            <p>Disagreed legacy cards grouped by box:</p>
            {Object.entries(item.disagreedByBox || {}).map(([box, cards]) => (
              <div key={box} className="mb-1">
                <b>{box}</b>:{" "}
                {cards
                  .map((card) => `${fact(card)} (recorded ${card.yes ? "yes" : "no"})`)
                  .join("; ")}
              </div>
            ))}
          </div>
        )}
        <table>
          <thead>
            <tr>
              <th>Seam</th>
              <th>Ink</th>
              <th>Fibres</th>
              <th>Gap</th>
              <th>Fit</th>
            </tr>
          </thead>
          <tbody>
            {item.seams.map((e, i) => (
              <tr key={e.from + "-" + i}>
                <td>
                  {e.from} → {e.to}
                </td>
                <td>{e.ink}</td>
                <td>{e.fibres}</td>
                <td>{e.gap}</td>
                <td>{pct(e.p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function InteractiveBuilder({ onAdmitted }) {
  const { c, s, path } = useContext(Folio);
  const defaultRows = useMemo(() => {
    const first = s.finding.candidates[0]?.names;
    if (first) return first.map((r) => [...r]);
    const half = c.length;
    return [
      c.fragments.slice(0, half).map((f) => f.id + "+"),
      c.fragments.slice(half).map((f) => f.id + "+"),
    ];
  }, [c, s.finding.candidates]);

  const [rows, setRows] = useState(defaultRows);
  const [selected, setSelected] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    setRows(defaultRows);
  }, [s.version]);

  const fragById = useMemo(
    () => Object.fromEntries(c.fragments.map((f) => [f.id, f])),
    [c],
  );

  const keyStr = rows.map((r) => r.join(".")).join("/");

  const handleSlotClick = (r, col) => {
    if (!selected) {
      setSelected({ r, col });
      return;
    }
    if (selected.r === r && selected.col === col) {
      setSelected(null);
      return;
    }
    const next = rows.map((row) => [...row]);
    const tmp = next[selected.r][selected.col];
    next[selected.r][selected.col] = next[r][col];
    next[r][col] = tmp;
    setRows(next);
    setSelected(null);
    setFeedback(null);
  };

  const toggleOrientation = (r, col) => {
    const tok = rows[r][col];
    const id = tok.slice(0, -1);
    const frag = fragById[id];
    if (!frag?.turn) {
      setFeedback({
        valid: false,
        reasons: [`Fragment ${id} does not allow reversal.`],
      });
      return;
    }
    const next = rows.map((row) => [...row]);
    next[r][col] = id + (tok.endsWith("+") ? "-" : "+");
    setRows(next);
    setFeedback(null);
  };

  const checkDraft = async () => {
    try {
      const res = await api(path + "/check", { key: keyStr });
      setFeedback(res);
      if (res.valid) onAdmitted(res.key);
    } catch (e) {
      setFeedback({ valid: false, reasons: [e.message] });
    }
  };

  return (
    <div className="paper">
      <h3>Interactive Reading Desk (Move / Swap / Reverse)</h3>
      <p>
        Select two strips to swap their positions, or use ↻ to reverse permitted
        strips. Text layout: <code>{keyStr}</code>
      </p>
      {rows.map((row, r) => (
        <div key={r} className="mb-2">
          <small>{r === 0 ? "Dawn" : "Dusk"}</small>
          <div className="strip-row">
            {row.map((tok, col) => {
              const id = tok.slice(0, -1);
              const rev = tok.endsWith("-");
              const frag = fragById[id];
              const isSel = selected?.r === r && selected?.col === col;
              const edges = frag
                ? rev
                  ? frag.marks[1] + frag.marks[0]
                  : frag.marks
                : "??";
              return (
                <div
                  key={col}
                  className={"desk-slot" + (isSel ? " desk-selected" : "")}
                >
                  <button
                    type="button"
                    className="slot-btn"
                    onClick={() => handleSlotClick(r, col)}
                    aria-pressed={isSel}
                  >
                    <small>
                      c{col} · {tok} [{edges}]
                    </small>
                    <span>{frag?.words || id}</span>
                  </button>
                  {frag?.turn && (
                    <button
                      type="button"
                      className="turn-btn"
                      onClick={() => toggleOrientation(r, col)}
                      aria-label={`Reverse ${id}`}
                    >
                      ↻
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div className="mt-2">
        <button type="button" onClick={checkDraft}>
          Check manual arrangement
        </button>
        <button type="button" onClick={() => setRows(defaultRows)}>
          Reset draft
        </button>
      </div>
      {feedback && (
        <div role="status" className="mt-2">
          {feedback.valid ? (
            <p>
              <strong>Admitted:</strong> {feedback.key}
            </p>
          ) : (
            <div role="alert">
              <strong>Rejected placement (other choices preserved):</strong>
              <ul>
                {(feedback.reasons || ["Not admitted"]).map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Table() {
  const { c, s, run, path } = useContext(Folio);
  const f = s.finding;
  const { pinned, inspectedFragment } = useSelector((v) => v);
  const dispatch = useDispatch();
  const [draft, edit] = useState("");
  const [notice, report] = useState("");
  const [tempAllowance, setTempAllowance] = useState(String(c.allowance));
  const [allowancePreview, setAllowancePreview] = useState(null);

  const choices = useMemo(
    () =>
      Array.from(
        new Set(
          [...f.candidates.map((t) => t.key), f.contrast].filter(Boolean),
        ),
      ),
    [f],
  );

  const inspectedObj = c.fragments.find((x) => x.id === inspectedFragment);
  const constrainingCards = inspectedObj
    ? c.cards.filter((card) => card.a === inspectedObj.id || card.b === inspectedObj.id)
    : [];
  const constrainingTests = inspectedObj
    ? c.tests.filter((t) => t.a === inspectedObj.id || t.b === inspectedObj.id)
    : [];

  return (
    <>
      <Finding f={f} />
      {f.museumLabel && (
        <div className="paper" aria-label="Museum label">
          <small>MUSEUM LABEL (≤ 90 WORDS)</small>
          <p className="mb-0">{f.museumLabel}</p>
        </div>
      )}
      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Reading table</h2>
          {choices.length > 0 && (
            <>
              <label>
                Candidate (Top {choices.length} ranked by seam score)
                <select value={draft} onChange={(e) => edit(e.target.value)}>
                  <option value="">Choose a reconstruction</option>
                  {choices.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <Witness
                code={draft || choices[0]}
                compareTo={pinned[0] || f.contrast}
              />
              <div>
                <button
                  type="button"
                  onClick={() =>
                    dispatch(selectionSlice.actions.setPinned([draft || choices[0]]))
                  }
                >
                  Pin reading
                </button>
                {f.contrast && (
                  <button type="button" onClick={() => edit(f.contrast)}>
                    Opposing reading
                  </button>
                )}
              </div>
              {pinned[0] && (
                <>
                  <h3>Pinned comparison</h3>
                  <Witness code={pinned[0]} compareTo={draft || choices[0]} />
                </>
              )}
            </>
          )}

          <InteractiveBuilder onAdmitted={(k) => edit(k)} />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = e.target.order.value.trim();
              run(async () => {
                const data = await api(path + "/check", { key: val });
                if (data.valid) {
                  report("Admitted");
                  edit(data.key);
                } else {
                  report("Rejected: " + (data.reasons || []).join(" "));
                }
              });
            }}
          >
            <label>
              Manual order key
              <input name="order" placeholder="A+.Q+.D+.I+.O+.H+/B+.W+.E+.N+.P+.G+" required />
            </label>
            <button type="submit">Check order</button>{" "}
            <span role="status">{notice}</span>
          </form>

          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const res = await api(
                  `${path}/analysis?allowance=${encodeURIComponent(tempAllowance)}`,
                );
                setAllowancePreview(res);
              });
            }}
          >
            <label>
              Temporary box allowance query (read-only)
              <input
                type="number"
                min="0"
                max="12"
                value={tempAllowance}
                onChange={(e) => setTempAllowance(e.target.value)}
              />
            </label>
            <button type="submit">Query allowance</button>
            {allowancePreview && (
              <p className="mt-1">
                Allowance {allowancePreview.allowance}:{" "}
                <strong>{allowancePreview.verdict}</strong> (
                {allowancePreview.total} physical, {allowancePreview.negative}{" "}
                denials, {allowancePreview.positive} affirmations)
              </p>
            )}
          </form>
        </section>

        <aside className="col-lg-5">
          <h2>Fragment tray</h2>
          <p>Click any word or fragment to inspect marks, slots, and evidence.</p>
          <div className="tray">
            {c.fragments.map((t) => (
              <button
                type="button"
                key={t.id}
                className={
                  "tray-item" + (inspectedFragment === t.id ? " tray-active" : "")
                }
                onClick={() => dispatch(selectionSlice.actions.inspectFragment(t.id))}
              >
                <small>
                  {t.id} / {t.marks} {t.turn ? "↻" : ""} · slots {t.slots.join(",")}
                </small>
                <span>{t.words}</span>
              </button>
            ))}
          </div>

          {inspectedObj && (
            <div className="paper" aria-label="Fragment inspector">
              <h3>Fragment {inspectedObj.id}: “{inspectedObj.words}”</h3>
              <p>
                Marks: <code>{inspectedObj.marks}</code> · Reversible:{" "}
                {inspectedObj.turn ? "Yes" : "No"} · Permitted columns:{" "}
                {inspectedObj.slots.join(", ")}
              </p>
              <p>
                Readings: ink {inspectedObj.ink}, fibres {inspectedObj.fibres},
                level {inspectedObj.level}
              </p>
              <p>
                Constraining legacy cards:{" "}
                {constrainingCards.length
                  ? constrainingCards
                      .map((r) => `${r.box}: ${fact(r)} (${r.yes ? "yes" : "no"})`)
                      .join("; ")
                  : "None"}
              </p>
              <p>
                Constraining inspections:{" "}
                {constrainingTests.length
                  ? constrainingTests.map((t) => `${t.id}: ${fact(t)}`).join("; ")
                  : "None"}
              </p>
            </div>
          )}

          <h3>Archive cards (allowance: {c.allowance} disputed boxes)</h3>
          {c.cards.map((r, i) => (
            <p key={i}>
              <b>{r.box}</b> · {fact(r)} / {r.yes ? "yes" : "no"}
            </p>
          ))}
        </aside>
      </div>
    </>
  );
}

function BranchTree({ branches, depth = 1 }) {
  return (
    <div className="ms-3">
      {branches.map((b) => (
        <div key={b.answer} className="mb-1">
          <p className="mb-0">
            <strong>{b.answer}</strong> (p={pct(b.prob)}, {b.size} worlds,
            budget→{b.budgetAfter}, blank→{b.blankAfter ? "avail" : "used"}):
            worst={b.worst}, exp={b.expected.toFixed(3)}, cost=
            {b.expectedCost.toFixed(2)} · next:{" "}
            <code>{b.nextDecision}</code>
          </p>
          {depth < 2 && b.nextChoices && b.nextChoices.length > 0 && (
            <details>
              <summary>Level {depth + 1} policy options ({b.nextChoices.length})</summary>
              {b.nextChoices.slice(0, 4).map((nc) => (
                <div key={nc.id} className="ms-2">
                  <small>
                    {nc.id}: worst={nc.worst}, exp={nc.expected.toFixed(3)},
                    expCost={nc.expectedCost.toFixed(2)}
                  </small>
                  {nc.branches.length > 0 && (
                    <BranchTree branches={nc.branches} depth={depth + 1} />
                  )}
                </div>
              ))}
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

function Lab() {
  const { s, c, path, role, send, run } = useContext(Folio);
  const [guide, save] = useState(null);
  const [revTest, setRevTest] = useState("");
  const [revAnswer, setRevAnswer] = useState("yes");
  const [revReason, setRevReason] = useState("");

  useEffect(() => {
    if (s.phase === "Study") run(async () => save(await api(path + "/plan")));
    else save(null);
  }, [s.version, s.phase]);

  const revisableReadings = s.readings.filter((r) => r.answer !== "blank");

  useEffect(() => {
    if (revisableReadings.length > 0 && !revTest) {
      setRevTest(revisableReadings[0].test);
      setRevAnswer(revisableReadings[0].answer === "yes" ? "no" : "yes");
    }
  }, [s.readings]);

  return (
    <>
      <Finding f={s.finding} />
      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Conservation desk</h2>
          <p>
            Remaining patches: {(s.remainingPatches || []).join(", ") || "none"}{" "}
            · Consumed patches: {(s.consumedPatches || []).join(", ") || "none"}{" "}
            · Blank allowance: {s.blankRemaining ? "1 available" : "used"}
          </p>
          {role === "curator" && s.phase === "Sealed" && (
            <button type="button" onClick={() => send({ action: "open" })}>
              Open collection
            </button>
          )}
          {role === "curator" && s.phase === "Study" && (
            <button type="button" onClick={() => send({ action: "submit" })}>
              Submit for review
            </button>
          )}
          {role === "historian" && s.phase === "Review" && (
            <button type="button" onClick={() => send({ action: "publish" })}>
              Publish finding
            </button>
          )}
          {s.pending && (
            <div className="paper">
              <h3>Pending · {s.pending}</h3>
              {role === "examiner" ? (
                ["yes", "no", "blank"].map((answer) => (
                  <button
                    type="button"
                    key={answer}
                    disabled={answer === "blank" && !s.blankRemaining}
                    onClick={() =>
                      send({ action: "record", test: s.pending, answer })
                    }
                  >
                    Record {answer}
                  </button>
                ))
              ) : (
                <p>Awaiting examiner reading for {s.pending}.</p>
              )}
            </div>
          )}
          <table>
            <thead>
              <tr>
                <th>Test</th>
                <th>Question</th>
                <th>Sites</th>
                <th>Cost</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {c.tests.map((t) => {
                const rd = s.readings.find((r) => r.test === t.id);
                return (
                  <tr key={t.id}>
                    <td>{t.id}</td>
                    <td>{fact(t)}</td>
                    <td>{t.patches.join(", ")}</td>
                    <td>{t.cost}</td>
                    <td>
                      {rd ? `${rd.answer} (rev ${rd.revision})` : "—"}
                      {s.phase === "Study" &&
                        role === "curator" &&
                        s.available.includes(t.id) && (
                          <button
                            type="button"
                            onClick={() =>
                              send({ action: "authorise", test: t.id })
                            }
                          >
                            Use {t.id}
                          </button>
                        )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {role === "examiner" &&
            s.phase === "Study" &&
            revisableReadings.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send({
                    action: "revise",
                    test: revTest,
                    answer: revAnswer,
                    reason: revReason,
                  });
                  setRevReason("");
                }}
              >
                <h3>Transcript revision (Appeal)</h3>
                <label>
                  Reading
                  <select
                    aria-label="Reading"
                    value={revTest}
                    onChange={(e) => {
                      const t = e.target.value;
                      setRevTest(t);
                      const cur = revisableReadings.find((r) => r.test === t);
                      if (cur) setRevAnswer(cur.answer === "yes" ? "no" : "yes");
                    }}
                  >
                    {revisableReadings.map((r) => (
                      <option key={r.test} value={r.test}>
                        {r.test} (current: {r.answer})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Corrected answer
                  <select
                    aria-label="Answer"
                    value={revAnswer}
                    onChange={(e) => setRevAnswer(e.target.value)}
                  >
                    <option value="yes">yes</option>
                    <option value="no">no</option>
                  </select>
                </label>
                <label>
                  Reason
                  <input
                    aria-label="Reason"
                    value={revReason}
                    onChange={(e) => setRevReason(e.target.value)}
                    required
                    placeholder="Reason for transcript correction"
                  />
                </label>
                <button type="submit">Revise</button>
              </form>
            )}
        </section>

        <aside className="col-lg-5">
          <h2>Inspection study (Exact Policy)</h2>
          {guide?.suspended && (
            <p role="alert">{guide.reason}</p>
          )}
          {guide && !guide.suspended && (
            <>
              <p>
                Preferred: <strong>{guide.preferred?.id || "STOP"}</strong> ·{" "}
                {guide.states} distinct states examined
              </p>
              {guide.choices.map((t, idx) => (
                <details key={t.id} open={idx === 0}>
                  <summary>
                    {idx === 0 ? "★ " : ""}
                    {t.id} · worst {t.worst} · exp {t.expected.toFixed(3)} ·
                    expCost {t.expectedCost.toFixed(2)}
                  </summary>
                  {t.branches.length > 0 ? (
                    <BranchTree branches={t.branches} depth={1} />
                  ) : (
                    <p className="ms-3">Stop immediately (0 additional cost).</p>
                  )}
                </details>
              ))}
            </>
          )}
        </aside>
      </div>
    </>
  );
}

function Archive({ initialVersion }) {
  const { s, c, id, path, run } = useContext(Folio);
  const [past, set] = useState(null);
  const [events, list] = useState([]);
  const [preview, show] = useState(null);

  useEffect(() => {
    run(async () => list(await api(path + "/events")));
  }, [s.version]);

  useEffect(() => {
    if (initialVersion !== undefined && initialVersion !== null) {
      run(async () => {
        set(await api(path + "?at=" + initialVersion));
        show(null);
      });
    }
  }, [initialVersion, id]);

  const v = past || s;
  const exp = v.finding.explanation;

  const evidencePackage = {
    folioId: id,
    version: v.version,
    phase: v.phase,
    collection: { name: c.name, revision: c.revision },
    modelVersion: v.modelVersion,
    finding: v.finding,
    events,
  };

  return (
    <>
      <h2>
        Ledger · version {v.version}{" "}
        {past ? "(Historical view — frozen)" : "(Live view)"}
      </h2>
      <div className="mb-2">
        {past && (
          <button
            type="button"
            onClick={() => {
              set(null);
              show(null);
            }}
          >
            Return to live
          </button>
        )}
        <a
          className="btn-link-style"
          download={`${id}-v${v.version}-evidence.json`}
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(evidencePackage, null, 2))
          }
        >
          Export evidence package
        </a>{" "}
        <button type="button" onClick={() => window.print()}>
          Print finding
        </button>
      </div>

      <Finding f={v.finding} />

      {exp && (
        <div className="paper">
          <h3>Defensible Explanation</h3>
          {exp.kind === "decisive" && (
            <p>
              Smallest decisive reading subset:{" "}
              <strong>
                {exp.minimalSubset.length
                  ? exp.minimalSubset.join(", ")
                  : "∅ (forced by fixed rules & legacy cards)"}
              </strong>{" "}
              (verified against {exp.smallerSubsetsTested} smaller subsets).
            </p>
          )}
          {exp.kind === "conflict" && (
            <>
              <p>
                Smallest inconsistent subset:{" "}
                <strong>{exp.minimalConflict.join(", ") || "∅"}</strong> (
                {exp.conflictSmallerSubsetsTested} smaller subsets checked).
              </p>
              <p>
                Smallest withdrawal to restore consistency:{" "}
                <strong>
                  {exp.repairable
                    ? exp.minimalWithdrawal.join(", ")
                    : "None (opening evidence alone is inconsistent)"}
                </strong>
              </p>
              <p>{exp.reason}</p>
            </>
          )}
          {exp.kind === "disputed" && (
            <p>
              Disputed: both denial and affirmation witnesses remain admissible.
            </p>
          )}
        </div>
      )}

      <div className="row g-4">
        <section className="col-md-6">
          <h3>Commands & Superseding History</h3>
          <div>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  set(await api(path + "?at=0"));
                  show(null);
                })
              }
            >
              v0
            </button>{" "}
            Opening state (Sealed)
          </div>
          {events.map((e) => (
            <div key={e.seq} className="mb-1">
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    set(await api(path + "?at=" + e.version));
                    show(null);
                  })
                }
              >
                v{e.version}
              </button>{" "}
              <strong>{e.actor}</strong> / {e.command.action}{" "}
              {e.command.test || ""} {e.command.answer || ""}{" "}
              {e.command.reason ? (
                <span className="badge-tag">Reason: {e.command.reason}</span>
              ) : null}
            </div>
          ))}
        </section>
        <section className="col-md-6">
          <h3>Reading history (v{v.version})</h3>
          {v.readings.map((r) => (
            <p key={r.test}>
              <strong>{r.test}</strong> · {r.answer} · rev {r.revision}
              {r.reason ? ` (${r.reason})` : ""}{" "}
              <button
                type="button"
                onClick={() =>
                  run(async () =>
                    show(
                      await api(
                        `${path}/analysis?at=${v.version}&omit=${r.test}`,
                      ),
                    ),
                  )
                }
              >
                Preview without {r.test}
              </button>
            </p>
          ))}
          {preview && (
            <>
              <h3>Temporary comparison (read-only)</h3>
              <Finding f={preview} />
            </>
          )}
        </section>
      </div>
    </>
  );
}

function DirectFolioRoute({ setFolioId }) {
  const { folioId, version } = useParams();
  useEffect(() => {
    if (folioId && /^[a-z0-9-]{1,40}$/.test(folioId)) {
      localStorage.folio = folioId;
      setFolioId(folioId);
    }
  }, [folioId]);
  return <Archive initialVersion={version !== undefined ? Number(version) : undefined} />;
}

function Desk({ role, logout }) {
  const [id, open] = useState(localStorage.folio || "citadel");
  const [c, save] = useState(null);
  const [msg, note] = useState("");
  const { folio: s, set, error, connState, setConnState, refresh } = useFolio(
    id,
    logout,
  );
  const path = "api/folio/" + id;

  const run = async (fn) => {
    try {
      note("");
      await fn();
    } catch (e) {
      note(e.message);
      if (e.kind === "expired") {
        setConnState("expired-session");
        logout();
      } else if (e.kind === "disconnected") {
        setConnState("disconnected");
      } else {
        setConnState("rejected");
      }
    }
  };

  useEffect(() => {
    run(async () => save(await api("api/collection")));
  }, []);

  const send = (body) =>
    run(async () => {
      setConnState("pending");
      const next = await api(path, {
        ...body,
        version: s.version,
        key: crypto.randomUUID(),
      });
      set(next);
      setConnState(next.pending ? "pending" : "accepted");
    });

  return (
    <main className="container py-4">
      <header>
        <b>PALIMPSEST / {role}</b>
        <span className="status-pill" data-state={connState}>
          Status: {connState}
        </span>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const nextId = e.target.folio.value.trim();
            localStorage.folio = nextId;
            open(nextId);
            store.dispatch(selectionSlice.actions.reset());
          }}
        >
          <input
            name="folio"
            aria-label="Folio"
            defaultValue={id}
            pattern="[a-z0-9\-]{1,40}"
            required
          />
          <button type="submit">Load</button>
        </form>
        <button type="button" onClick={logout}>
          Sign out
        </button>
      </header>
      <nav aria-label="Console navigation">
        <NavLink to="/">Reconstructions</NavLink>
        <NavLink to="/lab">Inspections</NavLink>
        <NavLink to="/ledger">Ledger</NavLink>
      </nav>
      {(msg || error) && (
        <p role="alert">
          {msg || error}{" "}
          <button type="button" onClick={refresh}>
            Refresh
          </button>
        </p>
      )}
      {s && c ? (
        <Folio.Provider value={{ s, c, path, id, run, send, role }}>
          <p>
            {c.name} ({c.revision}) / <strong>{id}</strong> / {s.phase} / v
            {s.version} · {s.budget} credits left · model {s.modelVersion}
          </p>
          <Routes key={id}>
            <Route path="/" element={<Table />} />
            <Route path="/lab" element={<Lab />} />
            <Route path="/ledger" element={<Archive />} />
            <Route
              path="/folio/:folioId"
              element={<DirectFolioRoute setFolioId={open} />}
            />
            <Route
              path="/folio/:folioId/v/:version"
              element={<DirectFolioRoute setFolioId={open} />}
            />
          </Routes>
        </Folio.Provider>
      ) : (
        <p>Reading the archive…</p>
      )}
    </main>
  );
}

function App() {
  const [role, enter] = useState(sessionStorage.role);
  const location = useLocation();

  useEffect(() => {
    if (!role && location.pathname !== "/") {
      sessionStorage.intendedPath = location.pathname + location.search;
    }
  }, [role, location]);

  return role ? (
    <Desk
      role={role}
      logout={() => {
        sessionStorage.clear();
        store.dispatch(selectionSlice.actions.reset());
        enter("");
      }}
    />
  ) : (
    <Login enter={enter} />
  );
}

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <App />
    </HashRouter>
  </Provider>,
);
