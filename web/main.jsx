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

const VERDICT_META = {
  Affirmed: { icon: "✓", cls: "verdict-affirmed", label: "AFFIRMED" },
  Denied: { icon: "✕", cls: "verdict-denied", label: "DENIED" },
  Disputed: { icon: "⚖", cls: "verdict-disputed", label: "DISPUTED" },
  Conflict: { icon: "⚠", cls: "verdict-conflict", label: "CONFLICT" },
};

const PHASES = ["Sealed", "Study", "Pending", "Review", "Published"];

const edgesMatch = (left, right) => {
  if (left === "^" || left === "$" || right === "^" || right === "$")
    return false;
  return left === "?" || right === "?" || left === right;
};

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
    <main className="auth-shell">
      <div className="auth-card">
        <div className="crest-badge">ROYAL ARCHIVE OF AVAR · CS-301L</div>
        <h1>Palimpsest</h1>
        <p className="auth-lead">
          Two witness depositions survive in narrow strips. One word of negation
          remains. Authenticate to enter your console desk.
        </p>
        <form onSubmit={login}>
          <label>
            Console Desk
            <select value={name} onChange={(e) => user(e.target.value)}>
              <option value="curator">Curator — Conservation Desk</option>
              <option value="examiner">Examiner — Transcription Desk</option>
              <option value="historian">Historian — Publication Desk</option>
            </select>
          </label>
          <label>
            Desk Access Phrase
            <input
              required
              type="password"
              placeholder="Enter desk password"
              value={password}
              onChange={(e) => pass(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary-wide">
            Enter Archive Studio
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
        <div className="auth-hint">
          <small>Local Development Credentials</small>
          <div>
            <code>curator-local</code> · <code>examiner-local</code> ·{" "}
            <code>historian-local</code>
          </div>
        </div>
      </div>
    </main>
  );
}

function PhaseStepper({ phase, budget, maxBudget, blankRemaining }) {
  return (
    <div className="phase-bar" aria-label="Folio workflow progress">
      <div className="stepper">
        {PHASES.map((p, idx) => {
          const curIdx = PHASES.indexOf(phase);
          const cls =
            p === phase
              ? "step-item step-current"
              : idx < curIdx
                ? "step-item step-done"
                : "step-item";
          return (
            <span key={p} className={cls}>
              {idx < curIdx ? "✓ " : p === phase ? "● " : ""}
              {p}
            </span>
          );
        })}
      </div>
      <div className="budget-pills">
        <span className="pill-info">
          Credits:{" "}
          {Array.from({ length: maxBudget }, (_, i) => (
            <span
              key={i}
              className={i < budget ? "pip pip-on" : "pip pip-off"}
              aria-hidden="true"
            />
          ))}{" "}
          <strong>
            {budget}/{maxBudget}
          </strong>
        </span>
        <span className="pill-info">
          Blank Allowance: <strong>{blankRemaining ? "1 left" : "Used"}</strong>
        </span>
      </div>
    </div>
  );
}

function Finding({ f }) {
  const vm = VERDICT_META[f.verdict] || VERDICT_META.Disputed;
  const denialPct = f.confidence == null ? 0 : Math.round(f.confidence * 100);
  return (
    <section className="metrics" aria-label="Archive finding summary">
      <div className={"metric-card " + vm.cls}>
        <small>Archive Finding</small>
        <strong>
          {vm.icon} {vm.label}
        </strong>
        <span className="metric-sub">
          {f.modelVersion} · {f.collectionRevision}
        </span>
      </div>
      <div className="metric-card">
        <small>Surviving Arrangements</small>
        <strong>{f.total}</strong>
        <span className="metric-sub">
          {f.distinctTranscriptions ?? "—"} distinct sentence pair(s)
        </span>
      </div>
      <div className="metric-card">
        <small>Denials / Affirmations</small>
        <strong>
          {f.negative} / {f.positive}
        </strong>
        <span className="metric-sub">
          {f.pairs} opposing pair{f.pairs === 1 ? "" : "s"} (D × A)
        </span>
      </div>
      <div className="metric-card">
        <small>Seam Weight for Denial</small>
        <strong>{f.confidence == null ? "—" : pct(f.confidence)}</strong>
        {f.confidence != null ? (
          <div
            className="weight-bar"
            aria-label={`Denial weight ${denialPct}%`}
          >
            <div className="weight-fill" style={{ width: `${denialPct}%` }} />
          </div>
        ) : (
          <span className="metric-sub">No admissible arrangement</span>
        )}
      </div>
    </section>
  );
}

function MuseumPlaque({ label }) {
  if (!label) return null;
  const words = label.trim().split(/\s+/).length;
  return (
    <section className="plaque" aria-label="Museum inscription label">
      <div className="plaque-head">
        <small>PROPOSED MUSEUM WALL INSCRIPTION</small>
        <span className="badge-tag">{words} / 90 words</span>
      </div>
      <blockquote>{label}</blockquote>
    </section>
  );
}

function Witness({ code, compareTo, heading }) {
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
        <div>
          {heading && <small className="d-block">{heading}</small>}
          <span
            className={
              "badge-tag " + (item.denied ? "tag-denial" : "tag-affirm")
            }
          >
            {item.denied
              ? "✕ [DENIAL] Queen shares row with NOT"
              : "✓ [AFFIRMATION] Queen apart from NOT"}
          </span>
        </div>
        <code className="key-pill">{item.key}</code>
      </div>

      {item.lines.map((text, rowIdx) => (
        <div key={rowIdx} className="deposition-row">
          <div className="row-label">
            <small>{rowIdx ? "DUSK (LOWER ROW)" : "DAWN (UPPER ROW)"}</small>
            <code>{item.names[rowIdx].join(" · ")}</code>
          </div>
          <div
            className="strip-row"
            role="list"
            aria-label={rowIdx ? "Dusk row" : "Dawn row"}
          >
            {item.names[rowIdx].map((tok, colIdx) => {
              const id = tok.slice(0, -1);
              const rev = tok.endsWith("-");
              const frag = fragById[id];
              const left = frag ? (rev ? frag.marks[1] : frag.marks[0]) : "?";
              const right = frag ? (rev ? frag.marks[0] : frag.marks[1]) : "?";
              const diff = other && other.names[rowIdx]?.[colIdx] !== tok;
              return (
                <button
                  type="button"
                  key={colIdx}
                  className={"strip-chip" + (diff ? " strip-diff" : "")}
                  onClick={() =>
                    dispatch(selectionSlice.actions.inspectFragment(id))
                  }
                  title={`Click to inspect fragment ${id}`}
                >
                  <div className="strip-edges">
                    <span className="edge-mark">{left}</span>
                    <small>
                      {tok} {diff ? "[DIFF]" : ""}
                    </small>
                    <span className="edge-mark">{right}</span>
                  </div>
                  <span className="strip-word">{frag?.words || id}</span>
                </button>
              );
            })}
          </div>
          <p className="sentence-text">“{text}”</p>
        </div>
      ))}

      <details>
        <summary>
          Seam Score {item.score.toFixed(4)} · Disputed Legacy Boxes:{" "}
          {item.rejected.length}
        </summary>
        {item.rejected.length === 0 ? (
          <p className="mt-2 mb-2">Agrees completely with every legacy box.</p>
        ) : (
          <div className="mt-2 mb-2">
            <strong>Disagreed legacy cards grouped by box:</strong>
            {Object.entries(item.disagreedByBox || {}).map(([box, cards]) => (
              <div key={box} className="ms-2 mt-1">
                <span className="badge-tag">{box}</span>{" "}
                {cards
                  .map(
                    (card) =>
                      `${fact(card)} (catalogue: ${card.yes ? "yes" : "no"})`,
                  )
                  .join("; ")}
              </div>
            ))}
          </div>
        )}
        <table>
          <thead>
            <tr>
              <th>Internal Seam</th>
              <th>Ink Sim</th>
              <th>Fibre Sim</th>
              <th>Height Gap</th>
              <th>Join Prob</th>
            </tr>
          </thead>
          <tbody>
            {item.seams.map((e, i) => (
              <tr key={e.from + "-" + i}>
                <td>
                  <code>
                    {e.from} → {e.to}
                  </code>
                </td>
                <td>{e.ink}</td>
                <td>{e.fibres}</td>
                <td>{e.gap}</td>
                <td>
                  <strong>{pct(e.p)}</strong>
                </td>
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
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <h3 className="m-0">Interactive Strip Bench (Swap &amp; Reverse)</h3>
        <code className="key-pill">{keyStr}</code>
      </div>
      <p className="text-muted-custom mt-1 mb-2">
        Click any two strips to exchange them, or press ↻ to reverse turnable
        strips. Live seam markers show edge compatibility.
      </p>
      {rows.map((row, r) => (
        <div key={r} className="mb-2">
          <small>{r === 0 ? "DAWN BENCH" : "DUSK BENCH"}</small>
          <div className="strip-row align-items-center">
            {row.map((tok, col) => {
              const id = tok.slice(0, -1);
              const rev = tok.endsWith("-");
              const frag = fragById[id];
              const isSel = selected?.r === r && selected?.col === col;
              const left = frag ? (rev ? frag.marks[1] : frag.marks[0]) : "?";
              const right = frag ? (rev ? frag.marks[0] : frag.marks[1]) : "?";

              let prevOk = true;
              if (col > 0) {
                const pTok = row[col - 1];
                const pFrag = fragById[pTok.slice(0, -1)];
                const pRight = pFrag
                  ? pTok.endsWith("-")
                    ? pFrag.marks[0]
                    : pFrag.marks[1]
                  : "?";
                prevOk = edgesMatch(pRight, left);
              }

              return (
                <React.Fragment key={col}>
                  {col > 0 && (
                    <span
                      className={prevOk ? "seam-ok" : "seam-bad"}
                      title={prevOk ? "Seam marks compatible" : "Seam mismatch"}
                    >
                      {prevOk ? "·" : "✕"}
                    </span>
                  )}
                  <div
                    className={"desk-slot" + (isSel ? " desk-selected" : "")}
                  >
                    <button
                      type="button"
                      className="slot-btn"
                      onClick={() => handleSlotClick(r, col)}
                      aria-pressed={isSel}
                    >
                      <small>
                        c{col} · {tok} [{left}
                        {right}]
                      </small>
                      <span>{frag?.words || id}</span>
                    </button>
                    {frag?.turn && (
                      <button
                        type="button"
                        className="turn-btn"
                        onClick={() => toggleOrientation(r, col)}
                        aria-label={`Reverse fragment ${id}`}
                        title={`Reverse ${id}`}
                      >
                        ↻
                      </button>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ))}
      <div className="mt-2 d-flex flex-wrap gap-2">
        <button type="button" onClick={checkDraft}>
          Validate Arrangement
        </button>
        <button
          type="button"
          className="btn-secondary-custom"
          onClick={() => {
            setRows(defaultRows);
            setSelected(null);
            setFeedback(null);
          }}
        >
          Reset Bench
        </button>
      </div>
      {feedback && (
        <div role="status" className="mt-2">
          {feedback.valid ? (
            <div className="alert-ok">
              <strong>✓ Admitted:</strong> {feedback.key} (score{" "}
              {feedback.score.toFixed(4)})
            </div>
          ) : (
            <div role="alert">
              <strong>
                ✕ Rejected placement (your other choices are preserved):
              </strong>
              <ul className="mb-0 mt-1">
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

  const activeKey = draft || choices[0] || "";
  const inspectedObj = c.fragments.find((x) => x.id === inspectedFragment);
  const constrainingCards = inspectedObj
    ? c.cards.filter(
        (card) => card.a === inspectedObj.id || card.b === inspectedObj.id,
      )
    : [];
  const constrainingTests = inspectedObj
    ? c.tests.filter((t) => t.a === inspectedObj.id || t.b === inspectedObj.id)
    : [];

  return (
    <>
      <Finding f={f} />
      <MuseumPlaque label={f.museumLabel} />

      <div className="row g-4">
        <section className="col-xl-7 col-lg-7">
          <h2>Reading Table &amp; Competing Witnesses</h2>

          {choices.length > 0 ? (
            <>
              <div className="d-flex flex-wrap gap-2 align-items-end mb-2">
                <label className="flex-grow-1 m-0">
                  Selected Reconstruction
                  <select
                    value={activeKey}
                    onChange={(e) => edit(e.target.value)}
                  >
                    {choices.map((v, i) => (
                      <option key={v} value={v}>
                        #{i + 1} · {v}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    dispatch(selectionSlice.actions.setPinned([activeKey]))
                  }
                >
                  Pin for Comparison
                </button>
                {f.contrast && (
                  <button
                    type="button"
                    className="btn-secondary-custom"
                    onClick={() => edit(f.contrast)}
                  >
                    Challenge (Opposing Reading)
                  </button>
                )}
              </div>

              <Witness
                code={activeKey}
                compareTo={pinned[0] || f.contrast}
                heading="ACTIVE WITNESS"
              />

              {pinned[0] && (
                <Witness
                  code={pinned[0]}
                  compareTo={activeKey}
                  heading="PINNED COMPARISON WITNESS"
                />
              )}

              <div className="paper">
                <h3 className="mt-0">Top Ranked Surviving Arrangements</h3>
                <div className="table-responsive">
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Reading</th>
                        <th>Score</th>
                        <th>Weight</th>
                        <th>Boxes</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {f.candidates.slice(0, 6).map((cand, idx) => (
                        <tr key={cand.key}>
                          <td>{idx + 1}</td>
                          <td>
                            <span
                              className={
                                "badge-tag " +
                                (cand.denied ? "tag-denial" : "tag-affirm")
                              }
                            >
                              {cand.denied ? "DENIAL" : "AFFIRM"}
                            </span>{" "}
                            <code>{cand.key}</code>
                          </td>
                          <td>{cand.score.toFixed(3)}</td>
                          <td>{pct(cand.weight)}</td>
                          <td>{cand.rejected.length}</td>
                          <td>
                            <button
                              type="button"
                              className="btn-sm-custom"
                              onClick={() => edit(cand.key)}
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {f.comparison && (
                <div className="paper">
                  <h3 className="mt-0">
                    Strongest Denial vs. Strongest Affirmation (Top Seam
                    Drivers)
                  </h3>
                  <p className="text-muted-custom mb-2">
                    Changed positions:{" "}
                    {f.comparison.changedPositions
                      .map((p) => `${p.row}[c${p.col}]: ${p.a} vs ${p.b}`)
                      .join(" · ")}
                  </p>
                  <table>
                    <thead>
                      <tr>
                        <th>Denial Seam</th>
                        <th>Affirmation Seam</th>
                        <th>Δ log(p)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {f.comparison.seamDiffs.slice(0, 4).map((d, i) => (
                        <tr key={i}>
                          <td>
                            <code>{d.aSeam}</code> ({d.aLogP.toFixed(4)})
                          </td>
                          <td>
                            <code>{d.bSeam}</code> ({d.bLogP.toFixed(4)})
                          </td>
                          <td>
                            <strong>
                              {d.delta >= 0 ? "+" : ""}
                              {d.delta.toFixed(4)}
                            </strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <div role="alert" className="mb-3">
              <strong>Conflict:</strong> No physical arrangement survives the
              active evidence. Review the Ledger tab for the minimal
              inconsistent subset and minimal withdrawal, or revise a transcript
              on the Inspections desk.
            </div>
          )}

          <InteractiveBuilder onAdmitted={(k) => edit(k)} />

          <div className="paper">
            <h3 className="mt-0">Manual Key Check &amp; Allowance Research</h3>
            <form
              className="d-flex flex-wrap gap-2 align-items-end mb-3"
              onSubmit={(e) => {
                e.preventDefault();
                const val = e.target.order.value.trim();
                run(async () => {
                  const data = await api(path + "/check", { key: val });
                  if (data.valid) {
                    report("✓ Admitted");
                    edit(data.key);
                  } else {
                    report("✕ Rejected: " + (data.reasons || []).join(" "));
                  }
                });
              }}
            >
              <label className="flex-grow-1 m-0">
                Full Arrangement Key
                <input
                  name="order"
                  placeholder="A+.Q+.D+.I+.O+.H+/B+.W+.E+.N+.P+.G+"
                  required
                />
              </label>
              <button type="submit">Check Key</button>
            </form>
            {notice && <p role="status">{notice}</p>}

            <form
              className="d-flex flex-wrap gap-2 align-items-end"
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
              <label className="m-0">
                Temporary Box Allowance (read-only)
                <input
                  type="number"
                  min="0"
                  max="12"
                  value={tempAllowance}
                  onChange={(e) => setTempAllowance(e.target.value)}
                />
              </label>
              <button type="submit" className="btn-secondary-custom">
                Test Allowance
              </button>
            </form>
            {allowancePreview && (
              <div className="alert-ok mt-2">
                Temporary allowance ={" "}
                <strong>{allowancePreview.allowance}</strong>:{" "}
                <strong>{allowancePreview.verdict}</strong> (
                {allowancePreview.total} physical, {allowancePreview.negative}{" "}
                denials, {allowancePreview.positive} affirmations — official
                folio unchanged).
              </div>
            )}
          </div>
        </section>

        <aside className="col-xl-5 col-lg-5">
          <h2>Fragment Tray &amp; Evidence</h2>
          <p className="text-muted-custom">
            Select any physical strip or word in a witness to inspect its edge
            marks, permitted columns, instrument readings, and constraints.
          </p>

          {inspectedObj && (
            <div
              className="paper inspector-card"
              aria-label="Fragment inspector"
            >
              <div className="d-flex justify-content-between align-items-center">
                <h3 className="m-0">
                  Strip {inspectedObj.id}: “{inspectedObj.words}”
                </h3>
                <button
                  type="button"
                  className="btn-sm-custom btn-secondary-custom"
                  onClick={() =>
                    dispatch(selectionSlice.actions.inspectFragment(null))
                  }
                >
                  Close
                </button>
              </div>
              <div className="inspector-grid mt-2">
                <div>
                  <small>Edge Marks</small>
                  <code>{inspectedObj.marks}</code>
                </div>
                <div>
                  <small>Reversible</small>
                  <span>{inspectedObj.turn ? "Yes (↻)" : "No"}</span>
                </div>
                <div>
                  <small>Permitted Cols</small>
                  <span>{inspectedObj.slots.join(", ")}</span>
                </div>
                <div>
                  <small>Ink / Fibres / Level</small>
                  <span>
                    {inspectedObj.ink} / {inspectedObj.fibres} /{" "}
                    {inspectedObj.level}
                  </span>
                </div>
              </div>
              <p className="mt-2 mb-1">
                <strong>Legacy Cards:</strong>{" "}
                {constrainingCards.length
                  ? constrainingCards
                      .map(
                        (r) =>
                          `[${r.box}] ${fact(r)} (${r.yes ? "yes" : "no"})`,
                      )
                      .join("; ")
                  : "None"}
              </p>
              <p className="mb-0">
                <strong>Modern Inspections:</strong>{" "}
                {constrainingTests.length
                  ? constrainingTests
                      .map((t) => `${t.id}: ${fact(t)}`)
                      .join("; ")
                  : "None"}
              </p>
            </div>
          )}

          <div className="tray">
            {c.fragments.map((t) => (
              <button
                type="button"
                key={t.id}
                className={
                  "tray-item" +
                  (inspectedFragment === t.id ? " tray-active" : "")
                }
                onClick={() =>
                  dispatch(selectionSlice.actions.inspectFragment(t.id))
                }
              >
                <div className="d-flex justify-content-between">
                  <small>
                    {t.id} · c{t.slots.join(",")}
                  </small>
                  <code>
                    {t.marks} {t.turn ? "↻" : ""}
                  </code>
                </div>
                <span>{t.words}</span>
              </button>
            ))}
          </div>

          <div className="paper">
            <h3 className="mt-0">
              Legacy Catalogue Cards (Allowance: {c.allowance} box
              {c.allowance === 1 ? "" : "es"})
            </h3>
            {c.cards.map((r, i) => (
              <div key={i} className="card-row">
                <span className="badge-tag">{r.box}</span>{" "}
                <span>{fact(r)}</span> → <strong>{r.yes ? "yes" : "no"}</strong>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </>
  );
}

function BranchTree({ branches, depth = 1 }) {
  return (
    <div className="branch-list">
      {branches.map((b) => (
        <div key={b.answer} className="branch-node">
          <div className="d-flex justify-content-between flex-wrap gap-1">
            <span>
              <span className="badge-tag">{b.answer.toUpperCase()}</span>{" "}
              <small>
                p={pct(b.prob)} · {b.size} worlds · budget→{b.budgetAfter} ·
                blank→{b.blankAfter ? "avail" : "used"}
              </small>
            </span>
            <span>
              worst <strong>{b.worst}</strong> · exp{" "}
              <strong>{b.expected.toFixed(3)}</strong> · next{" "}
              <code>{b.nextDecision}</code>
            </span>
          </div>
          {depth < 2 && b.nextChoices && b.nextChoices.length > 0 && (
            <details className="mt-1 mb-0">
              <summary>
                Expand Level {depth + 1} Policy ({b.nextChoices.length} options)
              </summary>
              {b.nextChoices.slice(0, 4).map((nc) => (
                <div key={nc.id} className="ms-2 mt-1">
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

  const allPatches = Array.from(
    new Set([...(s.remainingPatches || []), ...(s.consumedPatches || [])]),
  ).sort();

  return (
    <>
      <Finding f={s.finding} />
      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Conservation &amp; Transcription Desk</h2>

          <div className="paper">
            <div className="d-flex flex-wrap gap-2 align-items-center justify-content-between">
              <div>
                <small>WORKFLOW ACTION ({role.toUpperCase()})</small>
                <p className="mb-0">
                  Phase: <strong>{s.phase}</strong> · Version{" "}
                  <strong>v{s.version}</strong>
                </p>
              </div>
              <div className="d-flex flex-wrap gap-2">
                {role === "curator" && s.phase === "Sealed" && (
                  <button
                    type="button"
                    onClick={() => send({ action: "open" })}
                  >
                    Open Folio for Study
                  </button>
                )}
                {role === "curator" && s.phase === "Study" && (
                  <button
                    type="button"
                    onClick={() => send({ action: "submit" })}
                  >
                    Submit for Historian Review
                  </button>
                )}
                {role === "historian" && s.phase === "Review" && (
                  <button
                    type="button"
                    onClick={() => send({ action: "publish" })}
                  >
                    Publish Immutable Finding
                  </button>
                )}
              </div>
            </div>
          </div>

          {s.pending && (
            <div className="paper pending-card">
              <small>PENDING INSPECTION AUTHORISATION</small>
              <h3 className="mt-1">Awaiting Reading for {s.pending}</h3>
              {role === "examiner" ? (
                <div className="d-flex flex-wrap gap-2 mt-2">
                  {["yes", "no", "blank"].map((answer) => (
                    <button
                      type="button"
                      key={answer}
                      disabled={answer === "blank" && !s.blankRemaining}
                      onClick={() =>
                        send({ action: "record", test: s.pending, answer })
                      }
                    >
                      Record {answer.toUpperCase()}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mb-0">
                  Sign in as <strong>examiner</strong> to record the observation
                  for <code>{s.pending}</code>.
                </p>
              )}
            </div>
          )}

          <div className="paper">
            <small>PHYSICAL BACKING PATCH INVENTORY</small>
            <div className="patch-grid mt-2">
              {allPatches.map((p) => {
                const used = (s.consumedPatches || []).includes(p);
                return (
                  <span
                    key={p}
                    className={
                      used ? "patch-chip patch-used" : "patch-chip patch-free"
                    }
                  >
                    {used ? "✕ " : "● "}
                    {p} {used ? "(used)" : ""}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="paper">
            <h3 className="mt-0">Inspection Catalogue</h3>
            <div className="table-responsive">
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Question</th>
                    <th>Patches</th>
                    <th>Cost</th>
                    <th>Status / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {c.tests.map((t) => {
                    const rd = s.readings.find((r) => r.test === t.id);
                    const isAvail =
                      s.phase === "Study" &&
                      role === "curator" &&
                      s.available.includes(t.id);
                    return (
                      <tr key={t.id}>
                        <td>
                          <strong>{t.id}</strong>
                        </td>
                        <td>{fact(t)}</td>
                        <td>
                          <code>{t.patches.join(", ")}</code>
                        </td>
                        <td>{t.cost}</td>
                        <td>
                          {rd ? (
                            <span className="badge-tag">
                              {rd.answer.toUpperCase()} (rev {rd.revision})
                            </span>
                          ) : s.pending === t.id ? (
                            <span className="badge-tag">PENDING</span>
                          ) : isAvail ? (
                            <button
                              type="button"
                              className="btn-sm-custom"
                              onClick={() =>
                                send({ action: "authorise", test: t.id })
                              }
                            >
                              Authorise {t.id}
                            </button>
                          ) : (
                            <span className="text-muted-custom">
                              Unavailable
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {role === "examiner" &&
            s.phase === "Study" &&
            revisableReadings.length > 0 && (
              <div className="paper">
                <h3 className="mt-0">Transcript Correction (Appeal)</h3>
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
                  <div className="row g-2">
                    <div className="col-sm-6">
                      <label>
                        Reading to Revise
                        <select
                          aria-label="Reading"
                          value={revTest}
                          onChange={(e) => {
                            const t = e.target.value;
                            setRevTest(t);
                            const cur = revisableReadings.find(
                              (r) => r.test === t,
                            );
                            if (cur)
                              setRevAnswer(cur.answer === "yes" ? "no" : "yes");
                          }}
                        >
                          {revisableReadings.map((r) => (
                            <option key={r.test} value={r.test}>
                              {r.test} (current: {r.answer})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="col-sm-6">
                      <label>
                        Corrected Opposite Answer
                        <select
                          aria-label="Answer"
                          value={revAnswer}
                          onChange={(e) => setRevAnswer(e.target.value)}
                        >
                          <option value="yes">yes</option>
                          <option value="no">no</option>
                        </select>
                      </label>
                    </div>
                  </div>
                  <label>
                    Archival Reason (Required)
                    <input
                      aria-label="Reason"
                      value={revReason}
                      onChange={(e) => setRevReason(e.target.value)}
                      required
                      placeholder="e.g. Second reading of the archived image."
                    />
                  </label>
                  <button type="submit">Commit Revision (0 credits)</button>
                </form>
              </div>
            )}
        </section>

        <aside className="col-lg-5">
          <h2>Exact Inspection Policy</h2>
          {guide?.suspended && <p role="alert">{guide.reason}</p>}
          {!guide && s.phase !== "Study" && (
            <div className="paper">
              <p className="mb-0">
                Open the folio into <strong>Study</strong> phase to compute the
                exact minimax/expected decision tree.
              </p>
            </div>
          )}
          {guide && !guide.suspended && (
            <>
              <div className="paper policy-hero">
                <small>OPTIMAL NEXT DECISION</small>
                <div className="d-flex justify-content-between align-items-baseline mt-1">
                  <strong className="policy-pick">
                    ★ {guide.preferred?.id || "STOP"}
                  </strong>
                  <span>{guide.states} distinct states examined</span>
                </div>
                {guide.preferred && (
                  <div className="policy-kpis mt-2">
                    <div>
                      <small>Worst Pairs</small>
                      <strong>{guide.preferred.worst}</strong>
                    </div>
                    <div>
                      <small>Expected Pairs</small>
                      <strong>{guide.preferred.expected.toFixed(3)}</strong>
                    </div>
                    <div>
                      <small>Expected Cost</small>
                      <strong>{guide.preferred.expectedCost.toFixed(2)}</strong>
                    </div>
                  </div>
                )}
              </div>

              {guide.choices.map((t, idx) => (
                <details key={t.id} open={idx === 0}>
                  <summary>
                    {idx === 0 ? "★ " : ""}
                    {t.id} · worst {t.worst} · exp {t.expected.toFixed(3)} ·
                    cost {t.expectedCost.toFixed(2)}
                  </summary>
                  {t.branches.length > 0 ? (
                    <BranchTree branches={t.branches} depth={1} />
                  ) : (
                    <p className="ms-2 mt-2 mb-0">
                      Stop immediately (0 additional credits spent).
                    </p>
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
  const [previewOmit, setPreviewOmit] = useState("");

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
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <h2 className="m-0 border-0 p-0">
          Archive Ledger · Version v{v.version}
        </h2>
        <div className="d-flex flex-wrap gap-2">
          {past && (
            <button
              type="button"
              onClick={() => {
                set(null);
                show(null);
              }}
            >
              Return to Live (v{s.version})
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
            Export Evidence Package
          </a>
          <button
            type="button"
            className="btn-secondary-custom"
            onClick={() => window.print()}
          >
            Print Official Finding
          </button>
        </div>
      </div>

      {past && (
        <div className="alert-warn mb-3">
          <strong>Historical View Frozen at v{v.version}:</strong> Live updates
          will not overwrite this historical snapshot until you click Return to
          Live.
        </div>
      )}

      <Finding f={v.finding} />
      <MuseumPlaque label={v.finding.museumLabel} />

      {exp && (
        <div className="paper">
          <h3 className="mt-0">Smallest Defensible Explanation &amp; Proof</h3>
          {exp.kind === "decisive" && (
            <>
              <p>
                Smallest decisive reading subset:{" "}
                <strong>
                  {exp.minimalSubset.length
                    ? exp.minimalSubset.join(", ")
                    : "∅ (forced by physical rules & legacy cards alone)"}
                </strong>{" "}
                — exhaustively verified against{" "}
                <strong>{exp.smallerSubsetsTested}</strong> smaller subset(s).
              </p>
              {v.finding.proof && (
                <p className="mb-0 text-muted-custom">
                  Reproducible proof: checked{" "}
                  {v.finding.proof.totalPhysicalChecked} admissible opening
                  arrangements; opposite claim ({v.finding.proof.oppositeClaim})
                  has <strong>0 survivors</strong>; supporting witness:{" "}
                  <code>{v.finding.proof.supportingKey}</code>.
                </p>
              )}
            </>
          )}
          {exp.kind === "conflict" && (
            <>
              <p>
                <strong>Smallest Inconsistent Subset (MUS):</strong>{" "}
                <code>{exp.minimalConflict.join(", ") || "∅"}</code> (
                {exp.conflictSmallerSubsetsTested} smaller subsets tested).
              </p>
              <p>
                <strong>Smallest Restoring Withdrawal (MCS):</strong>{" "}
                <code>
                  {exp.repairable
                    ? exp.minimalWithdrawal.join(", ")
                    : "Unrepairable (opening evidence alone is inconsistent)"}
                </code>
              </p>
              <p className="mb-0 text-muted-custom">{exp.reason}</p>
            </>
          )}
          {exp.kind === "disputed" && (
            <p className="mb-0">
              Disputed: both denial and affirmation witnesses survive under the
              current evidence.
            </p>
          )}
        </div>
      )}

      <div className="row g-4">
        <section className="col-md-6">
          <div className="paper">
            <h3 className="mt-0">Decision Journal Timeline</h3>
            <div className="timeline-item">
              <button
                type="button"
                className={
                  "btn-sm-custom" +
                  (v.version === 0
                    ? " btn-active-ver"
                    : " btn-secondary-custom")
                }
                onClick={() =>
                  run(async () => {
                    set(await api(path + "?at=0"));
                    show(null);
                  })
                }
              >
                v0
              </button>
              <div>
                <strong>Opening Archive</strong> · Sealed state
              </div>
            </div>
            {events.map((e) => {
              const isRevision = e.command.action === "revise";
              return (
                <div
                  key={e.seq}
                  className={
                    "timeline-item" + (isRevision ? " timeline-revision" : "")
                  }
                >
                  <button
                    type="button"
                    className={
                      "btn-sm-custom" +
                      (v.version === e.version
                        ? " btn-active-ver"
                        : " btn-secondary-custom")
                    }
                    onClick={() =>
                      run(async () => {
                        set(await api(path + "?at=" + e.version));
                        show(null);
                      })
                    }
                  >
                    v{e.version}
                  </button>
                  <div>
                    <strong>{e.actor}</strong> ·{" "}
                    <span className="badge-tag">
                      {e.command.action.toUpperCase()}
                    </span>{" "}
                    {e.command.test || ""} {e.command.answer || ""}
                    {isRevision && (
                      <div className="mt-1">
                        <span className="badge-tag tag-denial">
                          SUPERSEDING REVISION
                        </span>{" "}
                        <em>“{e.command.reason}”</em>
                      </div>
                    )}
                    <div className="text-muted-custom">
                      <small>{new Date(e.at).toLocaleString()}</small>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="col-md-6">
          <div className="paper">
            <h3 className="mt-0">Active Readings at v{v.version}</h3>
            {v.readings.length === 0 ? (
              <p className="text-muted-custom mb-0">
                No modern inspections recorded at this version.
              </p>
            ) : (
              v.readings.map((r) => (
                <div key={r.test} className="reading-row">
                  <div>
                    <strong>{r.test}</strong> ·{" "}
                    <span className="badge-tag">{r.answer.toUpperCase()}</span>{" "}
                    <small>rev {r.revision}</small>
                    {r.reason && (
                      <div className="text-muted-custom">
                        Reason: <em>{r.reason}</em>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn-sm-custom btn-secondary-custom"
                    onClick={() =>
                      run(async () => {
                        setPreviewOmit(r.test);
                        show(
                          await api(
                            `${path}/analysis?at=${v.version}&omit=${r.test}`,
                          ),
                        );
                      })
                    }
                  >
                    Preview without {r.test}
                  </button>
                </div>
              ))
            )}
          </div>

          {preview && (
            <div className="paper">
              <h3 className="mt-0">
                Read-Only Counterfactual (Without {previewOmit})
              </h3>
              <p className="text-muted-custom">
                Does not restore patches, refund credits, or modify the official
                finding.
              </p>
              <Finding f={preview} />
            </div>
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
  return (
    <Archive
      initialVersion={version !== undefined ? Number(version) : undefined}
    />
  );
}

function Desk({ role, logout }) {
  const [id, open] = useState(localStorage.folio || "citadel");
  const [c, save] = useState(null);
  const [msg, note] = useState("");
  const {
    folio: s,
    set,
    error,
    connState,
    setConnState,
    refresh,
  } = useFolio(id, logout);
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
    <main className="container-xl py-3">
      <header>
        <div className="brand-group">
          <b>PALIMPSEST</b>
          <span className="role-chip">{role.toUpperCase()}</span>
          <span className="status-pill" data-state={connState}>
            {connState}
          </span>
        </div>
        <div className="header-controls">
          <form
            className="folio-form"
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
              aria-label="Folio identifier"
              defaultValue={id}
              pattern="[a-z0-9\-]{1,40}"
              required
            />
            <button type="submit">Load Folio</button>
          </form>
          <button
            type="button"
            className="btn-secondary-custom"
            onClick={logout}
          >
            Sign Out
          </button>
        </div>
      </header>

      <nav aria-label="Console navigation">
        <NavLink to="/">Reconstructions</NavLink>
        <NavLink to="/lab">Inspections</NavLink>
        <NavLink to="/ledger">Ledger &amp; Proofs</NavLink>
      </nav>

      {(msg || error) && (
        <div
          role="alert"
          className="d-flex justify-content-between align-items-center mb-3"
        >
          <span>{msg || error}</span>
          <button type="button" className="btn-sm-custom" onClick={refresh}>
            Retry
          </button>
        </div>
      )}

      {s && c ? (
        <Folio.Provider value={{ s, c, path, id, run, send, role }}>
          <div className="folio-banner">
            <div>
              <strong>{c.name}</strong> · Folio <code>{id}</code>
            </div>
            <PhaseStepper
              phase={s.phase}
              budget={s.budget}
              maxBudget={c.budget}
              blankRemaining={s.blankRemaining}
            />
          </div>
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
        <p>Reading the Royal Archive…</p>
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
