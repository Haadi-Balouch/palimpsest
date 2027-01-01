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
  Affirmed: { icon: "✓", cls: "tone-ok", label: "Affirmed" },
  Denied: { icon: "✕", cls: "tone-danger", label: "Denied" },
  Disputed: { icon: "⚖", cls: "tone-warn", label: "Disputed" },
  Conflict: { icon: "⚠", cls: "tone-danger", label: "Conflict" },
};

const PHASES = ["Sealed", "Study", "Pending", "Review", "Published"];

const edgesMatch = (left, right) => {
  if (left === "^" || left === "$" || right === "^" || right === "$")
    return false;
  return left === "?" || right === "?" || left === right;
};

function BrandMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="brand-svg"
    >
      <rect
        x="2.5"
        y="4"
        width="19"
        height="5.5"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect
        x="2.5"
        y="14.5"
        width="19"
        height="5.5"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="3 2"
      />
      <line
        x1="9"
        y1="4"
        x2="9"
        y2="9.5"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <line
        x1="15"
        y1="14.5"
        x2="15"
        y2="20"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <circle cx="15" cy="6.75" r="1.4" fill="currentColor" />
    </svg>
  );
}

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

  const roles = [
    { id: "curator", title: "Curator", desc: "Open, authorise & submit" },
    { id: "examiner", title: "Examiner", desc: "Record & revise readings" },
    { id: "historian", title: "Historian", desc: "Review & publish finding" },
  ];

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
    <main className="auth-page">
      <div className="auth-panel">
        <div className="auth-eyebrow">
          <BrandMark />
          <span>Royal Archive of Avar · Digital Studio</span>
        </div>
        <h1 className="auth-title">Palimpsest</h1>
        <p className="auth-subtitle">
          Two witness depositions survive in narrow paper strips. Between them,
          the word <em>“not”</em> appears once. Select your desk to enter.
        </p>

        <form onSubmit={login}>
          <div className="field-label">Select Console Desk</div>
          <div className="role-cards" role="radiogroup" aria-label="Console">
            {roles.map((r) => (
              <button
                type="button"
                key={r.id}
                role="radio"
                aria-checked={name === r.id}
                className={"role-card" + (name === r.id ? " is-selected" : "")}
                onClick={() => user(r.id)}
              >
                <strong>{r.title}</strong>
                <span>{r.desc}</span>
              </button>
            ))}
          </div>

          <label className="field-block">
            <span className="field-label">Desk Access Phrase</span>
            <input
              required
              type="password"
              placeholder={`Enter ${name} access phrase`}
              value={password}
              onChange={(e) => pass(e.target.value)}
              autoFocus
            />
          </label>

          <button type="submit" className="btn-ink btn-block">
            Enter Studio as {name.charAt(0).toUpperCase() + name.slice(1)}
          </button>

          {error && (
            <p role="alert" className="notice-error mt-3 mb-0">
              {error}
            </p>
          )}
        </form>

        <div className="auth-footnote">
          <span>Local desk phrases:</span>
          <code>curator-local</code>
          <code>examiner-local</code>
          <code>historian-local</code>
        </div>
      </div>
    </main>
  );
}

function PhaseBar({ c, id, s }) {
  const curIdx = PHASES.indexOf(s.phase);
  return (
    <div className="context-strip" aria-label="Folio status and workflow">
      <div className="context-left">
        <span className="context-collection">{c.name}</span>
        <span className="divider-dot" aria-hidden="true">
          ·
        </span>
        <code className="folio-code">{id}</code>
        <span className="divider-dot" aria-hidden="true">
          ·
        </span>
        <span className="context-meta">v{s.version}</span>
      </div>

      <div className="phase-track" aria-label={`Current phase ${s.phase}`}>
        {PHASES.map((p, idx) => (
          <span
            key={p}
            className={
              "phase-node" +
              (p === s.phase
                ? " is-active"
                : idx < curIdx
                  ? " is-complete"
                  : "")
            }
          >
            {idx < curIdx ? "✓ " : p === s.phase ? "● " : ""}
            {p}
          </span>
        ))}
      </div>

      <div className="context-right">
        <span className="resource-pill">
          Credits{" "}
          <strong>
            {s.budget}/{c.budget}
          </strong>
        </span>
        <span className="resource-pill">
          Blank <strong>{s.blankRemaining ? "1 left" : "Used"}</strong>
        </span>
      </div>
    </div>
  );
}

function Finding({ f }) {
  const vm = VERDICT_META[f.verdict] || VERDICT_META.Disputed;
  const denialPct = f.confidence == null ? 0 : Math.round(f.confidence * 100);

  return (
    <section className="kpi-strip" aria-label="Archive finding summary">
      <div className="kpi-cell">
        <span className="kpi-label">Archive Finding</span>
        <div className={"kpi-value " + vm.cls}>
          <span aria-hidden="true">{vm.icon}</span> {vm.label}
        </div>
        <span className="kpi-sub">
          {f.modelVersion} · {f.collectionRevision}
        </span>
      </div>

      <div className="kpi-cell">
        <span className="kpi-label">Surviving Physical</span>
        <div className="kpi-value">{f.total}</div>
        <span className="kpi-sub">
          {f.distinctTranscriptions ?? "—"} distinct sentence pair(s)
        </span>
      </div>

      <div className="kpi-cell">
        <span className="kpi-label">Denials / Affirmations</span>
        <div className="kpi-value">
          {f.negative} <span className="kpi-slash">/</span> {f.positive}
        </div>
        <span className="kpi-sub">{f.pairs} opposing pairs (D × A)</span>
      </div>

      <div className="kpi-cell">
        <span className="kpi-label">Weight for Denial</span>
        <div className="kpi-value">
          {f.confidence == null ? "—" : pct(f.confidence)}
        </div>
        {f.confidence != null ? (
          <div
            className="hair-meter"
            aria-label={`Denial weight ${denialPct}%`}
          >
            <div className="hair-fill" style={{ width: `${denialPct}%` }} />
          </div>
        ) : (
          <span className="kpi-sub">No admissible witness</span>
        )}
      </div>
    </section>
  );
}

function MuseumPlaque({ label }) {
  if (!label) return null;
  const words = label.trim().split(/\s+/).length;
  return (
    <section className="gallery-plaque" aria-label="Proposed museum label">
      <div className="plaque-meta">
        <span className="eyebrow">Gallery Inscription Label</span>
        <span className="micro-pill">{words} / 90 words</span>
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
    <article className="sheet-card">
      <div className="sheet-head">
        <div className="d-flex align-items-center gap-2 flex-wrap">
          {heading && <span className="eyebrow">{heading}</span>}
          <span
            className={
              "verdict-tag " + (item.denied ? "tag-denial" : "tag-affirm")
            }
          >
            {item.denied
              ? "✕ [DENIAL] Queen with NOT"
              : "✓ [AFFIRMATION] Queen apart from NOT"}
          </span>
        </div>
        <code className="key-mono">{item.key}</code>
      </div>

      {item.lines.map((text, rowIdx) => (
        <div key={rowIdx} className="vitrine-row">
          <div className="vitrine-row-head">
            <span className="eyebrow">
              {rowIdx ? "Dusk · Lower Deposition" : "Dawn · Upper Deposition"}
            </span>
            <span className="mono-muted">{item.names[rowIdx].join(" · ")}</span>
          </div>

          <div
            className="strip-rail"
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
                  className={"strip-tile" + (diff ? " is-diff" : "")}
                  onClick={() =>
                    dispatch(selectionSlice.actions.inspectFragment(id))
                  }
                  title={`Inspect fragment ${id}`}
                >
                  <div className="strip-tile-top">
                    <span className="edge-tag">{left}</span>
                    <span className="strip-id">
                      {tok}
                      {diff ? " · DIFF" : ""}
                    </span>
                    <span className="edge-tag">{right}</span>
                  </div>
                  <span className="strip-phrase">{frag?.words || id}</span>
                </button>
              );
            })}
          </div>

          <p className="deposition-quote">“{text}”</p>
        </div>
      ))}

      <details className="clean-details">
        <summary>
          Seam Analysis · log-score {item.score.toFixed(4)} ·{" "}
          {item.rejected.length} disputed legacy box
          {item.rejected.length === 1 ? "" : "es"}
        </summary>
        <div className="details-body">
          {item.rejected.length === 0 ? (
            <p className="muted-note mb-2">
              Consistent with all legacy catalogue boxes.
            </p>
          ) : (
            <div className="mb-3">
              <div className="eyebrow mb-1">Disagreed Cards by Box</div>
              {Object.entries(item.disagreedByBox || {}).map(([box, cards]) => (
                <div key={box} className="mb-1">
                  <span className="micro-pill">{box}</span>{" "}
                  <span className="muted-note">
                    {cards
                      .map(
                        (card) =>
                          `${fact(card)} (recorded ${card.yes ? "yes" : "no"})`,
                      )
                      .join("; ")}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="table-responsive">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Seam</th>
                  <th>Ink</th>
                  <th>Fibres</th>
                  <th>Gap</th>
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
          </div>
        </div>
      </details>
    </article>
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
    <div className="sheet-card">
      <div className="sheet-head">
        <div>
          <span className="eyebrow">Hands-On Reconstruction</span>
          <h3 className="card-heading">Interactive Strip Bench</h3>
        </div>
        <code className="key-mono">{keyStr}</code>
      </div>
      <p className="muted-note mb-3">
        Click any two strips to exchange positions, or press ↻ to reverse
        permitted strips. Seam indicators update live as you work.
      </p>

      {rows.map((row, r) => (
        <div key={r} className="vitrine-row">
          <div className="vitrine-row-head">
            <span className="eyebrow">{r === 0 ? "Dawn Row" : "Dusk Row"}</span>
          </div>
          <div className="strip-rail align-items-center">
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
                      className={prevOk ? "seam-dot-ok" : "seam-dot-bad"}
                      title={prevOk ? "Seam marks agree" : "Seam mismatch"}
                    >
                      {prevOk ? "·" : "✕"}
                    </span>
                  )}
                  <div className={"bench-tile" + (isSel ? " is-picked" : "")}>
                    <button
                      type="button"
                      className="bench-main"
                      onClick={() => handleSlotClick(r, col)}
                      aria-pressed={isSel}
                    >
                      <span className="strip-id">
                        c{col} · {tok} [{left}
                        {right}]
                      </span>
                      <span className="strip-phrase">{frag?.words || id}</span>
                    </button>
                    {frag?.turn && (
                      <button
                        type="button"
                        className="bench-turn"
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

      <div className="d-flex flex-wrap gap-2 mt-3">
        <button type="button" className="btn-ink" onClick={checkDraft}>
          Check Arrangement
        </button>
        <button
          type="button"
          className="btn-ghost"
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
        <div role="status" className="mt-3">
          {feedback.valid ? (
            <div className="notice-ok">
              <strong>✓ Admitted:</strong> <code>{feedback.key}</code> ·
              log-score {feedback.score.toFixed(4)}
            </div>
          ) : (
            <div role="alert" className="notice-error">
              <strong>✕ Placement rejected (other choices preserved):</strong>
              <ul className="mb-0 mt-1 ps-3">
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
  const [subTab, setSubTab] = useState("witnesses");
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

      <div className="row g-4 align-items-start">
        <section className="col-lg-8">
          <div className="section-bar">
            <h2 className="section-title">Reading Table</h2>
            <div className="segmented" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={subTab === "witnesses"}
                className={subTab === "witnesses" ? "is-on" : ""}
                onClick={() => setSubTab("witnesses")}
              >
                Witnesses &amp; Ranking
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === "bench"}
                className={subTab === "bench" ? "is-on" : ""}
                onClick={() => setSubTab("bench")}
              >
                Strip Bench
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === "research"}
                className={subTab === "research" ? "is-on" : ""}
                onClick={() => setSubTab("research")}
              >
                Key &amp; Allowance Lab
              </button>
            </div>
          </div>

          {subTab === "witnesses" && (
            <>
              {choices.length > 0 ? (
                <>
                  <div className="toolbar-row">
                    <label className="flex-grow-1 m-0">
                      <span className="sr-only">Choose reconstruction</span>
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
                      className="btn-ghost"
                      onClick={() =>
                        dispatch(selectionSlice.actions.setPinned([activeKey]))
                      }
                    >
                      Pin Witness
                    </button>
                    {f.contrast && (
                      <button
                        type="button"
                        className="btn-ink"
                        onClick={() => edit(f.contrast)}
                      >
                        Challenge · Opposing Reading
                      </button>
                    )}
                  </div>

                  <Witness
                    code={activeKey}
                    compareTo={pinned[0] || f.contrast}
                    heading="Active Witness"
                  />

                  {pinned[0] && (
                    <Witness
                      code={pinned[0]}
                      compareTo={activeKey}
                      heading="Pinned Comparison"
                    />
                  )}

                  <div className="sheet-card">
                    <div className="sheet-head">
                      <h3 className="card-heading">
                        Top Ranked Surviving Arrangements
                      </h3>
                      <span className="micro-pill">
                        Showing {Math.min(6, f.candidates.length)} of {f.total}
                      </span>
                    </div>
                    <div className="table-responsive">
                      <table className="clean-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Classification &amp; Key</th>
                            <th>Score</th>
                            <th>Weight</th>
                            <th>Boxes</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {f.candidates.slice(0, 6).map((cand, idx) => (
                            <tr
                              key={cand.key}
                              className={
                                cand.key === activeKey ? "row-selected" : ""
                              }
                            >
                              <td>{idx + 1}</td>
                              <td>
                                <span
                                  className={
                                    "verdict-tag " +
                                    (cand.denied ? "tag-denial" : "tag-affirm")
                                  }
                                >
                                  {cand.denied ? "DENIAL" : "AFFIRM"}
                                </span>{" "}
                                <code className="key-mono">{cand.key}</code>
                              </td>
                              <td>{cand.score.toFixed(3)}</td>
                              <td>{pct(cand.weight)}</td>
                              <td>{cand.rejected.length}</td>
                              <td className="text-end">
                                <button
                                  type="button"
                                  className="btn-xs"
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
                    <div className="sheet-card">
                      <h3 className="card-heading mb-1">
                        Strongest Denial vs. Strongest Affirmation
                      </h3>
                      <p className="muted-note mb-3">
                        Changed positions:{" "}
                        {f.comparison.changedPositions
                          .map((p) => `${p.row}[c${p.col}]: ${p.a} → ${p.b}`)
                          .join(" · ")}
                      </p>
                      <div className="table-responsive">
                        <table className="clean-table">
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
                                  <code>{d.aSeam}</code>{" "}
                                  <span className="muted-note">
                                    ({d.aLogP.toFixed(4)})
                                  </span>
                                </td>
                                <td>
                                  <code>{d.bSeam}</code>{" "}
                                  <span className="muted-note">
                                    ({d.bLogP.toFixed(4)})
                                  </span>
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
                    </div>
                  )}
                </>
              ) : (
                <div role="alert" className="notice-error">
                  <strong>Conflict:</strong> No physical arrangement survives
                  the active evidence. Open the <strong>Ledger</strong> tab to
                  inspect the minimal inconsistent subset and restoring
                  withdrawal, or revise a transcript on the{" "}
                  <strong>Inspections</strong> desk.
                </div>
              )}
            </>
          )}

          {subTab === "bench" && (
            <InteractiveBuilder
              onAdmitted={(k) => {
                edit(k);
                setSubTab("witnesses");
              }}
            />
          )}

          {subTab === "research" && (
            <div className="sheet-card">
              <h3 className="card-heading">Manual Arrangement Key Check</h3>
              <form
                className="toolbar-row mb-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const val = e.target.order.value.trim();
                  run(async () => {
                    const data = await api(path + "/check", { key: val });
                    if (data.valid) {
                      report("✓ Admitted into surviving set");
                      edit(data.key);
                    } else {
                      report("✕ Rejected: " + (data.reasons || []).join(" "));
                    }
                  });
                }}
              >
                <input
                  name="order"
                  className="flex-grow-1"
                  aria-label="Manual order key"
                  placeholder="A+.Q+.D+.I+.O+.H+/B+.W+.E+.N+.P+.G+"
                  required
                />
                <button type="submit" className="btn-ink">
                  Check Key
                </button>
              </form>
              {notice && (
                <p role="status" className="muted-note">
                  {notice}
                </p>
              )}

              <hr className="hair-divider" />

              <h3 className="card-heading">
                Temporary Disputed-Box Allowance (Read-Only)
              </h3>
              <p className="muted-note mb-2">
                Explore how relaxing or tightening legacy box disputes changes
                admissibility without mutating the opened folio.
              </p>
              <form
                className="toolbar-row"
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
                <input
                  type="number"
                  min="0"
                  max="12"
                  aria-label="Temporary box allowance"
                  value={tempAllowance}
                  onChange={(e) => setTempAllowance(e.target.value)}
                  style={{ width: 96 }}
                />
                <button type="submit" className="btn-ghost">
                  Run Counterfactual
                </button>
              </form>
              {allowancePreview && (
                <div className="notice-ok mt-3">
                  Allowance <strong>{allowancePreview.allowance}</strong>:{" "}
                  <strong>{allowancePreview.verdict}</strong> —{" "}
                  {allowancePreview.total} physical ({allowancePreview.negative}{" "}
                  denials, {allowancePreview.positive} affirmations).
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="col-lg-4">
          <div className="section-bar">
            <h2 className="section-title">Fragment Tray</h2>
            <span className="micro-pill">{c.fragments.length} strips</span>
          </div>

          {inspectedObj ? (
            <div
              className="sheet-card inspector-focus"
              aria-label="Fragment inspector"
            >
              <div className="sheet-head mb-2">
                <div>
                  <span className="eyebrow">Selected Fragment</span>
                  <h3 className="card-heading">
                    {inspectedObj.id} · “{inspectedObj.words}”
                  </h3>
                </div>
                <button
                  type="button"
                  className="btn-xs"
                  onClick={() =>
                    dispatch(selectionSlice.actions.inspectFragment(null))
                  }
                >
                  Clear
                </button>
              </div>
              <div className="spec-grid">
                <div>
                  <span className="kpi-label">Edges</span>
                  <code>{inspectedObj.marks}</code>
                </div>
                <div>
                  <span className="kpi-label">Turnable</span>
                  <span>{inspectedObj.turn ? "Yes (↻)" : "Fixed"}</span>
                </div>
                <div>
                  <span className="kpi-label">Slots</span>
                  <span>Col {inspectedObj.slots.join(", ")}</span>
                </div>
                <div>
                  <span className="kpi-label">Ink / Fib / Lvl</span>
                  <span>
                    {inspectedObj.ink} / {inspectedObj.fibres} /{" "}
                    {inspectedObj.level}
                  </span>
                </div>
              </div>
              <div className="mt-3 muted-note">
                <div>
                  <strong>Legacy Cards:</strong>{" "}
                  {constrainingCards.length
                    ? constrainingCards
                        .map(
                          (r) =>
                            `[${r.box}] ${fact(r)} (${r.yes ? "yes" : "no"})`,
                        )
                        .join("; ")
                    : "None"}
                </div>
                <div className="mt-1">
                  <strong>Inspections:</strong>{" "}
                  {constrainingTests.length
                    ? constrainingTests
                        .map((t) => `${t.id}: ${fact(t)}`)
                        .join("; ")
                    : "None"}
                </div>
              </div>
            </div>
          ) : (
            <p className="muted-note mb-2">
              Click any word in a witness or strip below to inspect its marks,
              permitted columns, and constraining evidence.
            </p>
          )}

          <div className="tray-grid">
            {c.fragments.map((t) => (
              <button
                type="button"
                key={t.id}
                className={
                  "tray-cell" + (inspectedFragment === t.id ? " is-active" : "")
                }
                onClick={() =>
                  dispatch(selectionSlice.actions.inspectFragment(t.id))
                }
              >
                <div className="tray-cell-top">
                  <span className="strip-id">
                    {t.id} · c{t.slots.join(",")}
                  </span>
                  <span className="edge-tag">
                    {t.marks}
                    {t.turn ? " ↻" : ""}
                  </span>
                </div>
                <span className="tray-word">{t.words}</span>
              </button>
            ))}
          </div>

          <div className="sheet-card mt-3">
            <div className="sheet-head mb-2">
              <h3 className="card-heading">Legacy Catalogue Cards</h3>
              <span className="micro-pill">Allowance ≤ {c.allowance}</span>
            </div>
            {c.cards.map((r, i) => (
              <div key={i} className="catalogue-line">
                <span className="micro-pill">{r.box}</span>
                <span>{fact(r)}</span>
                <strong className="ms-auto">{r.yes ? "yes" : "no"}</strong>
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
    <div className="branch-stack">
      {branches.map((b) => (
        <div key={b.answer} className="branch-item">
          <div className="d-flex justify-content-between flex-wrap gap-1">
            <span>
              <span className="micro-pill">{b.answer.toUpperCase()}</span>{" "}
              <span className="muted-note">
                p={pct(b.prob)} · {b.size} worlds · budget→{b.budgetAfter} ·
                blank→{b.blankAfter ? "avail" : "used"}
              </span>
            </span>
            <span className="mono-muted">
              w:{b.worst} · e:{b.expected.toFixed(3)} · next:{" "}
              <strong>{b.nextDecision}</strong>
            </span>
          </div>
          {depth < 2 && b.nextChoices && b.nextChoices.length > 0 && (
            <details className="clean-details mt-2 mb-0">
              <summary>
                Level {depth + 1} policy ({b.nextChoices.length} choices)
              </summary>
              <div className="details-body">
                {b.nextChoices.slice(0, 4).map((nc) => (
                  <div key={nc.id} className="mb-2">
                    <div className="mono-muted">
                      <strong>{nc.id}</strong> — worst {nc.worst}, exp{" "}
                      {nc.expected.toFixed(3)}, cost{" "}
                      {nc.expectedCost.toFixed(2)}
                    </div>
                    {nc.branches.length > 0 && (
                      <BranchTree branches={nc.branches} depth={depth + 1} />
                    )}
                  </div>
                ))}
              </div>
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
      <div className="row g-4 align-items-start">
        <section className="col-lg-7">
          <div className="section-bar">
            <h2 className="section-title">Conservation &amp; Transcription</h2>
            <span className="micro-pill">Desk: {role}</span>
          </div>

          <div className="sheet-card">
            <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div>
                <span className="eyebrow">Folio Lifecycle</span>
                <div className="mt-1">
                  Currently <strong>{s.phase}</strong> at version{" "}
                  <code>v{s.version}</code>
                </div>
              </div>
              <div className="d-flex flex-wrap gap-2">
                {role === "curator" && s.phase === "Sealed" && (
                  <button
                    type="button"
                    className="btn-ink"
                    onClick={() => send({ action: "open" })}
                  >
                    Open for Study
                  </button>
                )}
                {role === "curator" && s.phase === "Study" && (
                  <button
                    type="button"
                    className="btn-ink"
                    onClick={() => send({ action: "submit" })}
                  >
                    Submit for Review
                  </button>
                )}
                {role === "historian" && s.phase === "Review" && (
                  <button
                    type="button"
                    className="btn-ink"
                    onClick={() => send({ action: "publish" })}
                  >
                    Publish Finding
                  </button>
                )}
              </div>
            </div>
          </div>

          {s.pending && (
            <div className="sheet-card pending-highlight">
              <span className="eyebrow">Pending Examination</span>
              <h3 className="card-heading mt-1">
                Inspection <code>{s.pending}</code> awaiting transcript
              </h3>
              {role === "examiner" ? (
                <div className="d-flex flex-wrap gap-2 mt-3">
                  {["yes", "no", "blank"].map((answer) => (
                    <button
                      type="button"
                      key={answer}
                      className={answer === "blank" ? "btn-ghost" : "btn-ink"}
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
                <p className="muted-note mb-0 mt-1">
                  Switch to the <strong>examiner</strong> console to record the
                  reading for <code>{s.pending}</code>.
                </p>
              )}
            </div>
          )}

          <div className="sheet-card">
            <span className="eyebrow">Backing Patch Inventory</span>
            <div className="patch-wrap mt-2">
              {allPatches.map((p) => {
                const used = (s.consumedPatches || []).includes(p);
                return (
                  <span
                    key={p}
                    className={
                      used ? "patch-pill is-used" : "patch-pill is-free"
                    }
                  >
                    {used ? "✕ " : "● "}
                    {p}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="sheet-card">
            <h3 className="card-heading mb-2">Available Inspections</h3>
            <div className="table-responsive">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Claim</th>
                    <th>Patches</th>
                    <th>Cost</th>
                    <th className="text-end">Status</th>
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
                        <td className="text-end">
                          {rd ? (
                            <span className="micro-pill">
                              {rd.answer.toUpperCase()} · r{rd.revision}
                            </span>
                          ) : s.pending === t.id ? (
                            <span className="micro-pill">PENDING</span>
                          ) : isAvail ? (
                            <button
                              type="button"
                              className="btn-xs btn-ink"
                              onClick={() =>
                                send({ action: "authorise", test: t.id })
                              }
                            >
                              Authorise
                            </button>
                          ) : (
                            <span className="muted-note">—</span>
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
              <div className="sheet-card">
                <h3 className="card-heading mb-2">
                  Transcript Revision (Appeal)
                </h3>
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
                  <div className="row g-2 mb-2">
                    <div className="col-sm-6">
                      <label className="field-block">
                        <span className="field-label">Reading</span>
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
                      <label className="field-block">
                        <span className="field-label">Opposite Answer</span>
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
                  <label className="field-block mb-3">
                    <span className="field-label">Reason</span>
                    <input
                      aria-label="Reason"
                      value={revReason}
                      onChange={(e) => setRevReason(e.target.value)}
                      required
                      placeholder="Second reading of the archived image."
                    />
                  </label>
                  <button type="submit" className="btn-ink">
                    Record Revision (0 credits)
                  </button>
                </form>
              </div>
            )}
        </section>

        <aside className="col-lg-5">
          <div className="section-bar">
            <h2 className="section-title">Exact Policy</h2>
            {guide && !guide.suspended && (
              <span className="micro-pill">{guide.states} states</span>
            )}
          </div>

          {guide?.suspended && (
            <div role="alert" className="notice-error">
              {guide.reason}
            </div>
          )}

          {!guide && s.phase !== "Study" && (
            <div className="sheet-card">
              <p className="muted-note mb-0">
                Open the folio into <strong>Study</strong> phase to compute the
                exact inspection decision tree.
              </p>
            </div>
          )}

          {guide && !guide.suspended && (
            <>
              <div className="sheet-card policy-spotlight">
                <span className="eyebrow">Recommended Next Action</span>
                <div className="policy-headline">
                  {guide.preferred?.id || "STOP"}
                </div>
                {guide.preferred && (
                  <div className="policy-metrics">
                    <div>
                      <span className="kpi-label">Worst Pairs</span>
                      <strong>{guide.preferred.worst}</strong>
                    </div>
                    <div>
                      <span className="kpi-label">Expected Pairs</span>
                      <strong>{guide.preferred.expected.toFixed(3)}</strong>
                    </div>
                    <div>
                      <span className="kpi-label">Expected Cost</span>
                      <strong>{guide.preferred.expectedCost.toFixed(2)}</strong>
                    </div>
                  </div>
                )}
              </div>

              {guide.choices.map((t, idx) => (
                <details key={t.id} className="clean-details" open={idx === 0}>
                  <summary>
                    {idx === 0 ? "★ " : ""}
                    {t.id} · worst {t.worst} · exp {t.expected.toFixed(3)} ·
                    cost {t.expectedCost.toFixed(2)}
                  </summary>
                  <div className="details-body">
                    {t.branches.length > 0 ? (
                      <BranchTree branches={t.branches} depth={1} />
                    ) : (
                      <p className="muted-note mb-0">
                        Stop immediately (0 additional credits).
                      </p>
                    )}
                  </div>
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
      <div className="section-bar">
        <h2 className="section-title">
          Ledger &amp; Proofs · <code>v{v.version}</code>
        </h2>
        <div className="d-flex flex-wrap gap-2">
          {past && (
            <button
              type="button"
              className="btn-ink"
              onClick={() => {
                set(null);
                show(null);
              }}
            >
              Return to Live (v{s.version})
            </button>
          )}
          <a
            className="btn-ghost text-decoration-none"
            download={`${id}-v${v.version}-evidence.json`}
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(evidencePackage, null, 2))
            }
          >
            Export Evidence JSON
          </a>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => window.print()}
          >
            Print Finding
          </button>
        </div>
      </div>

      {past && (
        <div className="notice-warn mb-3">
          <strong>Historical View Frozen at v{v.version}:</strong> Live polling
          will not disturb this snapshot until you return to live.
        </div>
      )}

      <Finding f={v.finding} />
      <MuseumPlaque label={v.finding.museumLabel} />

      {exp && (
        <div className="sheet-card">
          <span className="eyebrow">Minimum Defensible Explanation</span>
          {exp.kind === "decisive" && (
            <>
              <p className="mt-2 mb-1">
                Smallest decisive subset:{" "}
                <strong>
                  {exp.minimalSubset.length
                    ? exp.minimalSubset.join(", ")
                    : "∅ (forced by physical rules & legacy cards)"}
                </strong>{" "}
                <span className="muted-note">
                  (verified against {exp.smallerSubsetsTested} smaller subsets)
                </span>
              </p>
              {v.finding.proof && (
                <p className="muted-note mb-0">
                  Proof: checked {v.finding.proof.totalPhysicalChecked} opening
                  arrangements; opposite claim ({v.finding.proof.oppositeClaim})
                  has <strong>0 survivors</strong>; witness:{" "}
                  <code>{v.finding.proof.supportingKey}</code>.
                </p>
              )}
            </>
          )}
          {exp.kind === "conflict" && (
            <>
              <p className="mt-2 mb-1">
                <strong>Minimal Inconsistent Subset (MUS):</strong>{" "}
                <code>{exp.minimalConflict.join(", ") || "∅"}</code>{" "}
                <span className="muted-note">
                  ({exp.conflictSmallerSubsetsTested} smaller subsets checked)
                </span>
              </p>
              <p className="mb-1">
                <strong>Minimal Restoring Withdrawal (MCS):</strong>{" "}
                <code>
                  {exp.repairable
                    ? exp.minimalWithdrawal.join(", ")
                    : "None (opening evidence alone is inconsistent)"}
                </code>
              </p>
              <p className="muted-note mb-0">{exp.reason}</p>
            </>
          )}
          {exp.kind === "disputed" && (
            <p className="muted-note mt-2 mb-0">
              Disputed: opposing denial and affirmation witnesses both survive.
            </p>
          )}
        </div>
      )}

      <div className="row g-4 align-items-start">
        <section className="col-md-6">
          <div className="sheet-card">
            <h3 className="card-heading mb-3">Decision Timeline</h3>
            <div className="rail-timeline">
              <div className="rail-entry">
                <button
                  type="button"
                  className={
                    "ver-btn" + (v.version === 0 ? " is-selected" : "")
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
                  <strong>Opening Collection</strong>
                  <div className="muted-note">Sealed baseline</div>
                </div>
              </div>

              {events.map((e) => {
                const isRevision = e.command.action === "revise";
                return (
                  <div
                    key={e.seq}
                    className={
                      "rail-entry" + (isRevision ? " is-revision" : "")
                    }
                  >
                    <button
                      type="button"
                      className={
                        "ver-btn" +
                        (v.version === e.version ? " is-selected" : "")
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
                      <div>
                        <strong>{e.actor}</strong> ·{" "}
                        <span className="micro-pill">
                          {e.command.action.toUpperCase()}
                        </span>{" "}
                        {e.command.test || ""} {e.command.answer || ""}
                      </div>
                      {isRevision && (
                        <div className="mt-1">
                          <span className="verdict-tag tag-denial">
                            SUPERSEDED TRANSCRIPT
                          </span>{" "}
                          <em>“{e.command.reason}”</em>
                        </div>
                      )}
                      <div className="mono-muted">
                        {new Date(e.at).toLocaleString()}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="col-md-6">
          <div className="sheet-card">
            <h3 className="card-heading mb-2">
              Active Readings at <code>v{v.version}</code>
            </h3>
            {v.readings.length === 0 ? (
              <p className="muted-note mb-0">
                No modern inspections recorded at this version.
              </p>
            ) : (
              v.readings.map((r) => (
                <div key={r.test} className="reading-line">
                  <div>
                    <strong>{r.test}</strong> ·{" "}
                    <span className="micro-pill">{r.answer.toUpperCase()}</span>{" "}
                    <span className="muted-note">rev {r.revision}</span>
                    {r.reason && (
                      <div className="muted-note mt-1">
                        Reason: <em>{r.reason}</em>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn-xs"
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
                    Omit {r.test}
                  </button>
                </div>
              ))
            )}
          </div>

          {preview && (
            <div className="sheet-card mt-3">
              <span className="eyebrow">
                Read-Only Counterfactual · Without {previewOmit}
              </span>
              <p className="muted-note mt-1 mb-2">
                Comparison only — official journal, credits, and patches remain
                unchanged.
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
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner container-xl">
          <div className="brand-lockup">
            <BrandMark />
            <span className="brand-word">Palimpsest</span>
            <span className="role-badge">{role}</span>
            <span className="conn-pill" data-state={connState}>
              <span className="conn-dot" aria-hidden="true" />
              {connState}
            </span>
          </div>

          <nav className="top-nav" aria-label="Console navigation">
            <NavLink to="/" end>
              Reconstructions
            </NavLink>
            <NavLink to="/lab">Inspections</NavLink>
            <NavLink to="/ledger">Ledger</NavLink>
          </nav>

          <div className="top-actions">
            <form
              className="folio-switcher"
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
              <button type="submit" className="btn-xs">
                Load
              </button>
            </form>
            <button type="button" className="btn-ghost btn-xs" onClick={logout}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="container-xl py-4">
        {(msg || error) && (
          <div
            role="alert"
            className="notice-error d-flex justify-content-between align-items-center mb-3"
          >
            <span>{msg || error}</span>
            <button type="button" className="btn-xs" onClick={refresh}>
              Retry
            </button>
          </div>
        )}

        {s && c ? (
          <Folio.Provider value={{ s, c, path, id, run, send, role }}>
            <PhaseBar c={c} id={id} s={s} />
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
          <p className="muted-note">Opening the Royal Archive…</p>
        )}
      </main>
    </div>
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
