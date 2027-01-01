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
  Affirmed: { icon: "✓", cls: "tone-ok", label: "AFFIRMED" },
  Denied: { icon: "✕", cls: "tone-danger", label: "DENIED" },
  Disputed: { icon: "⚖", cls: "tone-amber", label: "DISPUTED" },
  Conflict: { icon: "⚠", cls: "tone-danger", label: "CONFLICT" },
};

const PHASES = ["Sealed", "Study", "Pending", "Review", "Published"];

const edgesMatch = (left, right) => {
  if (left === "^" || left === "$" || right === "^" || right === "$")
    return false;
  return left === "?" || right === "?" || left === right;
};

function useTheme() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem("palimpsest-theme") || "dark",
  );
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("palimpsest-theme", theme);
  }, [theme]);
  const toggle = () => setTheme((t) => (t === "dark" ? "light" : "dark"));
  return { theme, toggle };
}

function ThemeToggle({ theme, toggle }) {
  return (
    <button
      type="button"
      className="theme-btn"
      onClick={toggle}
      aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
      title={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
    >
      <span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
      <span>{theme === "dark" ? "Light" : "Dark"}</span>
    </button>
  );
}

function BrandDiamond() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="brand-diamond"
    >
      <path
        d="M12 2L21 12L12 22L3 12L12 2Z"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M12 7L16.5 12L12 17L7.5 12L12 7Z"
        fill="currentColor"
        fillOpacity="0.3"
      />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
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

function Login({ enter, theme, toggleTheme }) {
  const [name, user] = useState("curator");
  const [password, pass] = useState("");
  const [showPass, setShowPass] = useState(false);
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
    <div className="login-shell">
      <header className="cmd-bar">
        <div className="cmd-bar-inner container-xl">
          <div className="brand-lockup">
            <BrandDiamond />
            <span className="brand-name">
              Palimpsest <span className="brand-accent">AVAR</span>
            </span>
          </div>
          <div className="d-flex align-items-center gap-2">
            <span className="mono-chip">ROYAL ARCHIVE STUDIO</span>
            <ThemeToggle theme={theme} toggle={toggleTheme} />
          </div>
        </div>
      </header>

      <main className="login-grid container-xl">
        <section className="login-hero">
          <div className="cmd-kicker">
            // FORENSIC MANUSCRIPT RECONSTRUCTION
          </div>
          <h1 className="hero-title">
            The Word That <span className="accent-text">Condemned</span> a Queen
          </h1>
          <p className="hero-desc">
            Reconstruct both witness depositions together, score physical seams
            with calibrated logistic inference, compute exact inspection
            policies under uncertainty, and audit immutable historical proofs.
          </p>

          <div className="hero-stats">
            <div className="hero-stat">
              <strong>2,160</strong>
              <span>SEAM SAMPLES</span>
            </div>
            <div className="hero-stat">
              <strong>339</strong>
              <span>POLICY STATES</span>
            </div>
            <div className="hero-stat">
              <strong>3 DESKS</strong>
              <span>RBAC CONSOLES</span>
            </div>
          </div>

          <div className="hud-card login-preview">
            <div className="cmd-kicker mb-2">● ARCHIVE CONSOLE ROLES</div>
            <div className="preview-line">
              <span className="pill-amber">CURATOR</span>
              <span>Open folio · Authorise inspections · Submit review</span>
              <code>curator-local</code>
            </div>
            <div className="preview-line">
              <span className="pill-cyan">EXAMINER</span>
              <span>Record yes / no / blank · Revise transcripts</span>
              <code>examiner-local</code>
            </div>
            <div className="preview-line">
              <span className="pill-ok">HISTORIAN</span>
              <span>Challenge witnesses · Verify proofs · Publish</span>
              <code>historian-local</code>
            </div>
          </div>
        </section>

        <section className="hud-card auth-terminal">
          <div className="terminal-prompt">
            <span>$ auth.console</span>
            <span className="live-dot-badge">● ONLINE</span>
          </div>
          <p className="muted-copy mb-3">
            Authenticate to access the Royal Archive consoles
          </p>

          <form onSubmit={login}>
            <label className="term-field">
              <span className="term-label">01 CONSOLE_DESK</span>
              <select value={name} onChange={(e) => user(e.target.value)}>
                <option value="curator">curator — Conservation Desk</option>
                <option value="examiner">examiner — Transcription Desk</option>
                <option value="historian">historian — Publication Desk</option>
              </select>
            </label>

            <label className="term-field">
              <span className="term-label">02 DESK_ACCESS_PHRASE</span>
              <div className="pass-wrap">
                <input
                  required
                  type={showPass ? "text" : "password"}
                  placeholder={`e.g. ${name}-local`}
                  value={password}
                  onChange={(e) => pass(e.target.value)}
                  autoFocus
                />
                <button
                  type="button"
                  className="show-btn"
                  onClick={() => setShowPass((v) => !v)}
                >
                  {showPass ? "HIDE" : "SHOW"}
                </button>
              </div>
            </label>

            <button type="submit" className="btn-accent btn-full mt-2">
              → AUTHENTICATE &amp; ENTER STUDIO
            </button>

            {error && (
              <div role="alert" className="banner-danger mt-3">
                {error}
              </div>
            )}
          </form>

          <div className="terminal-footer">
            <span>● API READY</span>
            <span>JWT HS256</span>
            <span>BCRYPT</span>
            <span>RBAC GUARD</span>
          </div>
        </section>
      </main>
    </div>
  );
}

function PhaseBar({ c, id, s }) {
  const curIdx = PHASES.indexOf(s.phase);
  return (
    <div className="status-ribbon" aria-label="Folio workflow and budget">
      <div className="d-flex align-items-center gap-2 flex-wrap">
        <span className="mono-chip">{c.name.toUpperCase()}</span>
        <code className="folio-tag">folio:{id}</code>
        <span className="mono-muted">v{s.version}</span>
      </div>

      <div className="phase-steps" aria-label={`Phase ${s.phase}`}>
        {PHASES.map((p, idx) => (
          <span
            key={p}
            className={
              "phase-pill" +
              (p === s.phase ? " is-current" : idx < curIdx ? " is-done" : "")
            }
          >
            {idx < curIdx ? "✓ " : p === s.phase ? "● " : ""}
            {p}
          </span>
        ))}
      </div>

      <div className="d-flex align-items-center gap-2 flex-wrap">
        <span className="budget-chip">
          CREDITS{" "}
          <strong>
            {s.budget}/{c.budget}
          </strong>
        </span>
        <span className="budget-chip">
          BLANK <strong>{s.blankRemaining ? "1 AVAIL" : "USED"}</strong>
        </span>
      </div>
    </div>
  );
}

function Finding({ f }) {
  const vm = VERDICT_META[f.verdict] || VERDICT_META.Disputed;
  const denialPct = f.confidence == null ? 0 : Math.round(f.confidence * 100);
  const affirmPct = f.confidence == null ? 0 : 100 - denialPct;

  return (
    <section className="kpi-grid" aria-label="Archive finding metrics">
      <div className="hud-card kpi-box">
        <div className="kpi-top">
          <span className="cmd-kicker">// FINDING</span>
          <span className={"kpi-icon " + vm.cls}>{vm.icon}</span>
        </div>
        <div className={"kpi-num " + vm.cls}>{vm.label}</div>
        <div className="kpi-foot">
          {f.modelVersion} · {f.collectionRevision}
        </div>
      </div>

      <div className="hud-card kpi-box">
        <div className="kpi-top">
          <span className="cmd-kicker">// SURVIVING_SET</span>
          <span className="kpi-icon tone-cyan">◈</span>
        </div>
        <div className="kpi-num tone-cyan">{f.total}</div>
        <div className="kpi-foot">
          {f.distinctTranscriptions ?? "—"} distinct transcription pairs
        </div>
      </div>

      <div className="hud-card kpi-box">
        <div className="kpi-top">
          <span className="cmd-kicker">// DISPUTE_PAIRS</span>
          <span className="kpi-icon tone-amber">⚖</span>
        </div>
        <div className="kpi-num tone-amber">
          {f.negative} <span className="kpi-dim">/</span> {f.positive}
        </div>
        <div className="kpi-foot">{f.pairs} opposing pairs (D × A)</div>
      </div>

      <div className="hud-card kpi-box">
        <div className="kpi-top">
          <span className="cmd-kicker">// DENIAL_WEIGHT</span>
          <span className="kpi-icon tone-ok">◎</span>
        </div>
        <div className="kpi-num">
          {f.confidence == null ? "—" : pct(f.confidence)}
        </div>
        {f.confidence != null ? (
          <div
            className="dual-bar"
            title={`Denial ${denialPct}% / Affirmation ${affirmPct}%`}
          >
            <div className="dual-denial" style={{ width: `${denialPct}%` }} />
            <div className="dual-affirm" style={{ width: `${affirmPct}%` }} />
          </div>
        ) : (
          <div className="kpi-foot">No admissible arrangement</div>
        )}
      </div>
    </section>
  );
}

function CandidateChart({ candidates }) {
  if (!candidates || candidates.length === 0) return null;
  const top = candidates.slice(0, 6);
  const maxW = Math.max(...top.map((c) => c.weight || 0), 0.01);
  return (
    <div className="hud-card">
      <div className="d-flex justify-content-between align-items-center mb-2">
        <span className="cmd-kicker">
          // SEAM_PROBABILITY_WEIGHT_DISTRIBUTION
        </span>
        <span className="mono-muted">Top {top.length} ranked</span>
      </div>
      <div className="chart-bars">
        {top.map((c, i) => {
          const widthPct = Math.max(
            4,
            Math.round(((c.weight || 0) / maxW) * 100),
          );
          return (
            <div key={c.key} className="chart-row">
              <span className="mono-muted">#{i + 1}</span>
              <span className={c.denied ? "pill-danger" : "pill-ok"}>
                {c.denied ? "DEN" : "AFF"}
              </span>
              <div className="chart-track">
                <div
                  className={c.denied ? "chart-fill-danger" : "chart-fill-ok"}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
              <span className="mono-val">{pct(c.weight || 0)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MuseumPlaque({ label }) {
  if (!label) return null;
  const words = label.trim().split(/\s+/).length;
  return (
    <section className="hud-card plaque-card" aria-label="Museum inscription">
      <div className="d-flex justify-content-between align-items-center mb-2">
        <span className="cmd-kicker">// PROPOSED_MUSEUM_INSCRIPTION</span>
        <span className="mono-chip">{words} / 90 WORDS</span>
      </div>
      <blockquote className="plaque-quote">{label}</blockquote>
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
    <article className="hud-card">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
        <div className="d-flex align-items-center gap-2 flex-wrap">
          {heading && <span className="cmd-kicker">// {heading}</span>}
          <span className={item.denied ? "pill-danger" : "pill-ok"}>
            {item.denied
              ? "✕ [DENIAL] Q WITH N"
              : "✓ [AFFIRMATION] Q APART FROM N"}
          </span>
        </div>
        <code className="key-code">{item.key}</code>
      </div>

      {item.lines.map((text, rowIdx) => (
        <div key={rowIdx} className="dep-block">
          <div className="d-flex justify-content-between align-items-center flex-wrap mb-2">
            <span className="cmd-kicker">
              {rowIdx ? "02 DUSK_ROW (LOWER)" : "01 DAWN_ROW (UPPER)"}
            </span>
            <span className="mono-muted">{item.names[rowIdx].join(" · ")}</span>
          </div>

          <div
            className="strip-flex"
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
                  className={"strip-node" + (diff ? " is-diff" : "")}
                  onClick={() =>
                    dispatch(selectionSlice.actions.inspectFragment(id))
                  }
                  title={`Inspect fragment ${id}`}
                >
                  <div className="strip-top">
                    <span className="edge-pill">{left}</span>
                    <span className="mono-id">
                      {tok}
                      {diff ? " [DIFF]" : ""}
                    </span>
                    <span className="edge-pill">{right}</span>
                  </div>
                  <span className="strip-text">{frag?.words || id}</span>
                </button>
              );
            })}
          </div>

          <p className="dep-sentence">“{text}”</p>
        </div>
      ))}

      <details className="hud-details">
        <summary>
          SEAM_RECORD · score {item.score.toFixed(4)} · disputed boxes:{" "}
          {item.rejected.length}
        </summary>
        <div className="details-inner">
          {item.rejected.length === 0 ? (
            <p className="muted-copy mb-2">
              Agrees completely with all legacy catalogue boxes.
            </p>
          ) : (
            <div className="mb-3">
              <div className="cmd-kicker mb-1">DISAGREED CARDS BY BOX</div>
              {Object.entries(item.disagreedByBox || {}).map(([box, cards]) => (
                <div key={box} className="mb-1">
                  <span className="pill-amber">{box}</span>{" "}
                  <span className="muted-copy">
                    {cards
                      .map(
                        (card) =>
                          `${fact(card)} (catalogue: ${card.yes ? "yes" : "no"})`,
                      )
                      .join("; ")}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="table-responsive">
            <table className="hud-table">
              <thead>
                <tr>
                  <th>SEAM</th>
                  <th>INK</th>
                  <th>FIBRES</th>
                  <th>GAP</th>
                  <th>PROB</th>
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
                      <strong className="tone-cyan">{pct(e.p)}</strong>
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
        reasons: [`Fragment ${id} cannot be reversed.`],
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
    <div className="hud-card">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <span className="cmd-kicker">// INTERACTIVE_STRIP_BENCH</span>
        <code className="key-code">{keyStr}</code>
      </div>
      <p className="muted-copy mb-3">
        Click two strips to swap positions, or press ↻ to reverse turnable
        strips. Live seam indicators verify edge compatibility.
      </p>

      {rows.map((row, r) => (
        <div key={r} className="dep-block">
          <div className="cmd-kicker mb-2">
            {r === 0 ? "01 DAWN_BENCH" : "02 DUSK_BENCH"}
          </div>
          <div className="strip-flex align-items-center">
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
                    <span className={prevOk ? "tone-ok" : "tone-danger"}>
                      {prevOk ? "·" : "✕"}
                    </span>
                  )}
                  <div className={"bench-box" + (isSel ? " is-picked" : "")}>
                    <button
                      type="button"
                      className="bench-btn"
                      onClick={() => handleSlotClick(r, col)}
                      aria-pressed={isSel}
                    >
                      <span className="mono-id">
                        c{col} · {tok} [{left}
                        {right}]
                      </span>
                      <span className="strip-text">{frag?.words || id}</span>
                    </button>
                    {frag?.turn && (
                      <button
                        type="button"
                        className="flip-btn"
                        onClick={() => toggleOrientation(r, col)}
                        aria-label={`Reverse ${id}`}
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
        <button type="button" className="btn-accent" onClick={checkDraft}>
          VALIDATE ARRANGEMENT
        </button>
        <button
          type="button"
          className="btn-outline"
          onClick={() => {
            setRows(defaultRows);
            setSelected(null);
            setFeedback(null);
          }}
        >
          RESET BENCH
        </button>
      </div>

      {feedback && (
        <div role="status" className="mt-3">
          {feedback.valid ? (
            <div className="banner-ok">
              <strong>✓ ADMITTED:</strong> <code>{feedback.key}</code> · score{" "}
              {feedback.score.toFixed(4)}
            </div>
          ) : (
            <div role="alert" className="banner-danger">
              <strong>✕ REJECTED (other choices preserved):</strong>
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
      <div className="page-head">
        <div>
          <div className="cmd-kicker">// RECONSTRUCTION_CONSOLE</div>
          <h1 className="page-title">
            Reading <span className="accent-text">Table</span>
          </h1>
        </div>
        <div className="seg-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "witnesses"}
            className={subTab === "witnesses" ? "is-active" : ""}
            onClick={() => setSubTab("witnesses")}
          >
            Witnesses
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "bench"}
            className={subTab === "bench" ? "is-active" : ""}
            onClick={() => setSubTab("bench")}
          >
            Strip Bench
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "research"}
            className={subTab === "research" ? "is-active" : ""}
            onClick={() => setSubTab("research")}
          >
            Key &amp; Allowance
          </button>
        </div>
      </div>

      <Finding f={f} />
      <MuseumPlaque label={f.museumLabel} />

      <div className="row g-4 align-items-start">
        <section className="col-lg-8">
          {subTab === "witnesses" && (
            <>
              {choices.length > 0 ? (
                <>
                  <div className="action-strip">
                    <select
                      aria-label="Select candidate reconstruction"
                      value={activeKey}
                      onChange={(e) => edit(e.target.value)}
                      className="flex-grow-1"
                    >
                      {choices.map((v, i) => (
                        <option key={v} value={v}>
                          #{i + 1} · {v}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() =>
                        dispatch(selectionSlice.actions.setPinned([activeKey]))
                      }
                    >
                      PIN WITNESS
                    </button>
                    {f.contrast && (
                      <button
                        type="button"
                        className="btn-accent"
                        onClick={() => edit(f.contrast)}
                      >
                        CHALLENGE · OPPOSING
                      </button>
                    )}
                  </div>

                  <Witness
                    code={activeKey}
                    compareTo={pinned[0] || f.contrast}
                    heading="ACTIVE_WITNESS"
                  />

                  {pinned[0] && (
                    <Witness
                      code={pinned[0]}
                      compareTo={activeKey}
                      heading="PINNED_COMPARISON"
                    />
                  )}

                  <CandidateChart candidates={f.candidates} />

                  <div className="hud-card">
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <span className="cmd-kicker">
                        // TOP_RANKED_CANDIDATES
                      </span>
                      <span className="mono-muted">
                        {Math.min(6, f.candidates.length)} of {f.total}
                      </span>
                    </div>
                    <div className="table-responsive">
                      <table className="hud-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>CLASS &amp; KEY</th>
                            <th>SCORE</th>
                            <th>WEIGHT</th>
                            <th>BOXES</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {f.candidates.slice(0, 6).map((cand, idx) => (
                            <tr
                              key={cand.key}
                              className={
                                cand.key === activeKey ? "is-selected-row" : ""
                              }
                            >
                              <td>{idx + 1}</td>
                              <td>
                                <span
                                  className={
                                    cand.denied ? "pill-danger" : "pill-ok"
                                  }
                                >
                                  {cand.denied ? "DENIAL" : "AFFIRM"}
                                </span>{" "}
                                <code className="key-code">{cand.key}</code>
                              </td>
                              <td>{cand.score.toFixed(3)}</td>
                              <td>{pct(cand.weight)}</td>
                              <td>{cand.rejected.length}</td>
                              <td className="text-end">
                                <button
                                  type="button"
                                  className="btn-mini"
                                  onClick={() => edit(cand.key)}
                                >
                                  VIEW
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {f.comparison && (
                    <div className="hud-card">
                      <div className="cmd-kicker mb-1">
                        // STRONGEST_DENIAL_VS_AFFIRMATION_DRIVERS
                      </div>
                      <p className="muted-copy mb-2">
                        Changed positions:{" "}
                        {f.comparison.changedPositions
                          .map((p) => `${p.row}[c${p.col}]: ${p.a} → ${p.b}`)
                          .join(" · ")}
                      </p>
                      <div className="table-responsive">
                        <table className="hud-table">
                          <thead>
                            <tr>
                              <th>DENIAL SEAM</th>
                              <th>AFFIRMATION SEAM</th>
                              <th>Δ LOG(P)</th>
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
                                  <strong className="tone-amber">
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
                <div role="alert" className="banner-danger">
                  <strong>CONFLICT:</strong> No physical arrangement survives
                  active evidence. Inspect the <strong>Ledger</strong> for
                  minimal inconsistent subset &amp; restoring withdrawal, or
                  revise a transcript on the <strong>Inspections</strong> desk.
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
            <div className="hud-card">
              <div className="cmd-kicker mb-2">// MANUAL_KEY_VERIFIER</div>
              <form
                className="action-strip mb-3"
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
                <input
                  name="order"
                  className="flex-grow-1"
                  aria-label="Manual order key"
                  placeholder="A+.Q+.D+.I+.O+.H+/B+.W+.E+.N+.P+.G+"
                  required
                />
                <button type="submit" className="btn-accent">
                  VERIFY KEY
                </button>
              </form>
              {notice && (
                <p role="status" className="muted-copy">
                  {notice}
                </p>
              )}

              <hr className="hud-sep" />

              <div className="cmd-kicker mb-2">
                // TEMPORARY_BOX_ALLOWANCE_QUERY (READ-ONLY)
              </div>
              <form
                className="action-strip"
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
                <button type="submit" className="btn-outline">
                  RUN COUNTERFACTUAL
                </button>
              </form>
              {allowancePreview && (
                <div className="banner-ok mt-3">
                  Allowance <strong>{allowancePreview.allowance}</strong> →{" "}
                  <strong>{allowancePreview.verdict}</strong> (
                  {allowancePreview.total} physical, {allowancePreview.negative}{" "}
                  denials, {allowancePreview.positive} affirmations — folio
                  unchanged).
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="col-lg-4">
          {inspectedObj && (
            <div
              className="hud-card inspector-active"
              aria-label="Fragment inspector"
            >
              <div className="d-flex justify-content-between align-items-center mb-2">
                <span className="cmd-kicker">// FRAGMENT_INSPECTOR</span>
                <button
                  type="button"
                  className="btn-mini"
                  onClick={() =>
                    dispatch(selectionSlice.actions.inspectFragment(null))
                  }
                >
                  CLOSE
                </button>
              </div>
              <h3 className="sub-title">
                {inspectedObj.id} · “{inspectedObj.words}”
              </h3>
              <div className="spec-2x2 mt-2">
                <div>
                  <span className="cmd-kicker">MARKS</span>
                  <code>{inspectedObj.marks}</code>
                </div>
                <div>
                  <span className="cmd-kicker">REVERSIBLE</span>
                  <span>{inspectedObj.turn ? "YES (↻)" : "NO"}</span>
                </div>
                <div>
                  <span className="cmd-kicker">SLOTS</span>
                  <span>Col {inspectedObj.slots.join(", ")}</span>
                </div>
                <div>
                  <span className="cmd-kicker">INK/FIB/LVL</span>
                  <span>
                    {inspectedObj.ink}/{inspectedObj.fibres}/
                    {inspectedObj.level}
                  </span>
                </div>
              </div>
              <div className="muted-copy mt-2">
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
          )}

          <div className="hud-card">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="cmd-kicker">// FRAGMENT_TRAY</span>
              <span className="mono-muted">{c.fragments.length} strips</span>
            </div>
            <div className="tray-2col">
              {c.fragments.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className={
                    "tray-btn" +
                    (inspectedFragment === t.id ? " is-active" : "")
                  }
                  onClick={() =>
                    dispatch(selectionSlice.actions.inspectFragment(t.id))
                  }
                >
                  <div className="d-flex justify-content-between">
                    <span className="mono-id">
                      {t.id}·c{t.slots.join(",")}
                    </span>
                    <span className="edge-pill">
                      {t.marks}
                      {t.turn ? "↻" : ""}
                    </span>
                  </div>
                  <span className="strip-text">{t.words}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="hud-card">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="cmd-kicker">// LEGACY_CATALOGUE</span>
              <span className="mono-muted">allowance ≤ {c.allowance}</span>
            </div>
            {c.cards.map((r, i) => (
              <div key={i} className="cat-row">
                <span className="pill-amber">{r.box}</span>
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
    <div className="branch-col">
      {branches.map((b) => (
        <div key={b.answer} className="branch-box">
          <div className="d-flex justify-content-between flex-wrap gap-1">
            <span>
              <span className="mono-chip">{b.answer.toUpperCase()}</span>{" "}
              <span className="mono-muted">
                p={pct(b.prob)} · {b.size}w · cr→{b.budgetAfter} · blk→
                {b.blankAfter ? "1" : "0"}
              </span>
            </span>
            <span className="mono-muted">
              w:{b.worst} · e:{b.expected.toFixed(3)} · next{" "}
              <strong className="tone-amber">{b.nextDecision}</strong>
            </span>
          </div>
          {depth < 2 && b.nextChoices && b.nextChoices.length > 0 && (
            <details className="hud-details mt-2 mb-0">
              <summary>
                LEVEL_{depth + 1}_BRANCHES ({b.nextChoices.length})
              </summary>
              <div className="details-inner">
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
      <div className="page-head">
        <div>
          <div className="cmd-kicker">// CONSERVATION_AND_TRANSCRIPTION</div>
          <h1 className="page-title">
            Inspection <span className="accent-text">Console</span>
          </h1>
        </div>
        <span className="mono-chip">ACTIVE DESK: {role.toUpperCase()}</span>
      </div>

      <Finding f={s.finding} />

      <div className="row g-4 align-items-start">
        <section className="col-lg-7">
          <div className="hud-card">
            <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div>
                <div className="cmd-kicker">// FOLIO_LIFECYCLE_CONTROL</div>
                <div className="mt-1">
                  Phase: <strong className="tone-amber">{s.phase}</strong> ·
                  Version <code>v{s.version}</code>
                </div>
              </div>
              <div className="d-flex flex-wrap gap-2">
                {role === "curator" && s.phase === "Sealed" && (
                  <button
                    type="button"
                    className="btn-accent"
                    onClick={() => send({ action: "open" })}
                  >
                    OPEN FOR STUDY
                  </button>
                )}
                {role === "curator" && s.phase === "Study" && (
                  <button
                    type="button"
                    className="btn-accent"
                    onClick={() => send({ action: "submit" })}
                  >
                    SUBMIT FOR REVIEW
                  </button>
                )}
                {role === "historian" && s.phase === "Review" && (
                  <button
                    type="button"
                    className="btn-accent"
                    onClick={() => send({ action: "publish" })}
                  >
                    PUBLISH FINDING
                  </button>
                )}
              </div>
            </div>
          </div>

          {s.pending && (
            <div className="hud-card pending-box">
              <div className="cmd-kicker">// PENDING_EXAMINATION</div>
              <h3 className="sub-title mt-1">
                Awaiting Examiner Transcript for <code>{s.pending}</code>
              </h3>
              {role === "examiner" ? (
                <div className="d-flex flex-wrap gap-2 mt-3">
                  {["yes", "no", "blank"].map((answer) => (
                    <button
                      type="button"
                      key={answer}
                      className={
                        answer === "blank" ? "btn-outline" : "btn-accent"
                      }
                      disabled={answer === "blank" && !s.blankRemaining}
                      onClick={() =>
                        send({ action: "record", test: s.pending, answer })
                      }
                    >
                      RECORD {answer.toUpperCase()}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="muted-copy mb-0 mt-1">
                  Sign in as <strong>examiner</strong> to record the observation
                  for <code>{s.pending}</code>.
                </p>
              )}
            </div>
          )}

          <div className="hud-card">
            <div className="cmd-kicker mb-2">// PHYSICAL_PATCH_INVENTORY</div>
            <div className="patch-list">
              {allPatches.map((p) => {
                const used = (s.consumedPatches || []).includes(p);
                return (
                  <span
                    key={p}
                    className={
                      used ? "patch-item is-used" : "patch-item is-free"
                    }
                  >
                    {used ? "✕ " : "● "}
                    {p}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="hud-card">
            <div className="cmd-kicker mb-2">// INSPECTION_CATALOGUE</div>
            <div className="table-responsive">
              <table className="hud-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>CLAIM</th>
                    <th>PATCHES</th>
                    <th>COST</th>
                    <th className="text-end">STATUS</th>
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
                            <span className="pill-cyan">
                              {rd.answer.toUpperCase()} · r{rd.revision}
                            </span>
                          ) : s.pending === t.id ? (
                            <span className="pill-amber">PENDING</span>
                          ) : isAvail ? (
                            <button
                              type="button"
                              className="btn-mini btn-accent"
                              onClick={() =>
                                send({ action: "authorise", test: t.id })
                              }
                            >
                              USE {t.id}
                            </button>
                          ) : (
                            <span className="mono-muted">—</span>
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
              <div className="hud-card">
                <div className="cmd-kicker mb-2">
                  // TRANSCRIPT_REVISION_APPEAL
                </div>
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
                      <label className="term-field">
                        <span className="term-label">01 READING</span>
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
                      <label className="term-field">
                        <span className="term-label">02 OPPOSITE_ANSWER</span>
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
                  <label className="term-field mb-3">
                    <span className="term-label">03 REVISION_REASON</span>
                    <input
                      aria-label="Reason"
                      value={revReason}
                      onChange={(e) => setRevReason(e.target.value)}
                      required
                      placeholder="Second reading of the archived image."
                    />
                  </label>
                  <button type="submit" className="btn-accent">
                    COMMIT REVISION (0 CREDITS)
                  </button>
                </form>
              </div>
            )}
        </section>

        <aside className="col-lg-5">
          {guide?.suspended && (
            <div role="alert" className="banner-danger">
              {guide.reason}
            </div>
          )}

          {!guide && s.phase !== "Study" && (
            <div className="hud-card">
              <div className="cmd-kicker mb-1">// EXACT_POLICY_ENGINE</div>
              <p className="muted-copy mb-0">
                Open the folio into <strong>Study</strong> phase to compute the
                exact minimax &amp; expected decision policy.
              </p>
            </div>
          )}

          {guide && !guide.suspended && (
            <>
              <div className="hud-card policy-card">
                <div className="d-flex justify-content-between align-items-center">
                  <span className="cmd-kicker">// OPTIMAL_NEXT_DECISION</span>
                  <span className="mono-muted">{guide.states} states</span>
                </div>
                <div className="policy-pick">
                  ★ {guide.preferred?.id || "STOP"}
                </div>
                {guide.preferred && (
                  <div className="policy-3col">
                    <div>
                      <span className="cmd-kicker">WORST</span>
                      <strong>{guide.preferred.worst}</strong>
                    </div>
                    <div>
                      <span className="cmd-kicker">EXPECTED</span>
                      <strong>{guide.preferred.expected.toFixed(3)}</strong>
                    </div>
                    <div>
                      <span className="cmd-kicker">EXP COST</span>
                      <strong>{guide.preferred.expectedCost.toFixed(2)}</strong>
                    </div>
                  </div>
                )}
              </div>

              {guide.choices.map((t, idx) => (
                <details key={t.id} className="hud-details" open={idx === 0}>
                  <summary>
                    {idx === 0 ? "★ " : ""}
                    {t.id} · worst {t.worst} · exp {t.expected.toFixed(3)} ·
                    cost {t.expectedCost.toFixed(2)}
                  </summary>
                  <div className="details-inner">
                    {t.branches.length > 0 ? (
                      <BranchTree branches={t.branches} depth={1} />
                    ) : (
                      <p className="muted-copy mb-0">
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
      <div className="page-head">
        <div>
          <div className="cmd-kicker">// IMMUTABLE_ARCHIVE_LEDGER</div>
          <h1 className="page-title">
            Audit <span className="accent-text">Ledger</span> · v{v.version}
          </h1>
        </div>
        <div className="d-flex flex-wrap gap-2">
          {past && (
            <button
              type="button"
              className="btn-accent"
              onClick={() => {
                set(null);
                show(null);
              }}
            >
              RETURN TO LIVE (v{s.version})
            </button>
          )}
          <a
            className="btn-outline text-decoration-none"
            download={`${id}-v${v.version}-evidence.json`}
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(evidencePackage, null, 2))
            }
          >
            EXPORT EVIDENCE JSON
          </a>
          <button
            type="button"
            className="btn-outline"
            onClick={() => window.print()}
          >
            PRINT FINDING
          </button>
        </div>
      </div>

      {past && (
        <div className="banner-warn mb-3">
          <strong>HISTORICAL VIEW FROZEN AT v{v.version}:</strong> Live polling
          will not overwrite this snapshot until you return to live.
        </div>
      )}

      <Finding f={v.finding} />
      <MuseumPlaque label={v.finding.museumLabel} />

      {exp && (
        <div className="hud-card">
          <div className="cmd-kicker mb-2">
            // MINIMUM_DEFENSIBLE_EXPLANATION_AND_PROOF
          </div>
          {exp.kind === "decisive" && (
            <>
              <p className="mb-1">
                Smallest decisive reading subset:{" "}
                <strong className="tone-amber">
                  {exp.minimalSubset.length
                    ? exp.minimalSubset.join(", ")
                    : "∅ (forced by fixed rules & legacy cards)"}
                </strong>{" "}
                <span className="muted-copy">
                  (exhaustively checked against {exp.smallerSubsetsTested}{" "}
                  smaller subsets)
                </span>
              </p>
              {v.finding.proof && (
                <p className="muted-copy mb-0">
                  Reproducible proof: {v.finding.proof.totalPhysicalChecked}{" "}
                  opening arrangements checked · opposite claim (
                  {v.finding.proof.oppositeClaim}) has{" "}
                  <strong>0 survivors</strong> · witness:{" "}
                  <code>{v.finding.proof.supportingKey}</code>
                </p>
              )}
            </>
          )}
          {exp.kind === "conflict" && (
            <>
              <p className="mb-1">
                <strong>Minimal Inconsistent Subset (MUS):</strong>{" "}
                <code>{exp.minimalConflict.join(", ") || "∅"}</code> (
                {exp.conflictSmallerSubsetsTested} smaller subsets tested)
              </p>
              <p className="mb-1">
                <strong>Minimal Restoring Withdrawal (MCS):</strong>{" "}
                <code>
                  {exp.repairable
                    ? exp.minimalWithdrawal.join(", ")
                    : "None (opening evidence alone is inconsistent)"}
                </code>
              </p>
              <p className="muted-copy mb-0">{exp.reason}</p>
            </>
          )}
          {exp.kind === "disputed" && (
            <p className="muted-copy mb-0">
              Disputed: opposing denial and affirmation witnesses both survive.
            </p>
          )}
        </div>
      )}

      <div className="row g-4 align-items-start">
        <section className="col-md-6">
          <div className="hud-card">
            <div className="cmd-kicker mb-3">// DECISION_JOURNAL_LOG</div>
            <div className="log-list">
              <div className="log-row">
                <button
                  type="button"
                  className={
                    "ver-pill" + (v.version === 0 ? " is-selected" : "")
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
                  <strong>Opening Archive</strong>
                  <div className="muted-copy">Sealed baseline state</div>
                </div>
              </div>

              {events.map((e) => {
                const isRevision = e.command.action === "revise";
                return (
                  <div
                    key={e.seq}
                    className={"log-row" + (isRevision ? " is-rev" : "")}
                  >
                    <button
                      type="button"
                      className={
                        "ver-pill" +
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
                        <span className="pill-cyan">
                          {e.command.action.toUpperCase()}
                        </span>{" "}
                        {e.command.test || ""} {e.command.answer || ""}
                      </div>
                      {isRevision && (
                        <div className="mt-1">
                          <span className="pill-danger">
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
          <div className="hud-card">
            <div className="cmd-kicker mb-2">
              // ACTIVE_READINGS_AT_V{v.version}
            </div>
            {v.readings.length === 0 ? (
              <p className="muted-copy mb-0">
                No modern inspections recorded at this version.
              </p>
            ) : (
              v.readings.map((r) => (
                <div key={r.test} className="cat-row">
                  <div>
                    <strong>{r.test}</strong> ·{" "}
                    <span className="pill-amber">{r.answer.toUpperCase()}</span>{" "}
                    <span className="mono-muted">rev {r.revision}</span>
                    {r.reason && (
                      <div className="muted-copy mt-1">
                        Reason: <em>{r.reason}</em>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn-mini ms-auto"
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
                    OMIT {r.test}
                  </button>
                </div>
              ))
            )}
          </div>

          {preview && (
            <div className="hud-card">
              <div className="cmd-kicker mb-1">
                // READ_ONLY_COUNTERFACTUAL · WITHOUT_{previewOmit}
              </div>
              <p className="muted-copy mb-2">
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

function Desk({ role, logout, theme, toggleTheme }) {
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
    <div className="console-shell">
      <header className="cmd-bar">
        <div className="cmd-bar-inner container-xl">
          <div className="brand-lockup">
            <BrandDiamond />
            <span className="brand-name">
              Palimpsest <span className="brand-accent">AVAR</span>
            </span>
            <nav className="cmd-nav" aria-label="Console navigation">
              <NavLink to="/" end>
                Reading Table
              </NavLink>
              <NavLink to="/lab">Inspections</NavLink>
              <NavLink to="/ledger">Ledger</NavLink>
            </nav>
          </div>

          <div className="cmd-right">
            <form
              className="folio-input-group"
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
              <button type="submit" className="btn-mini">
                LOAD
              </button>
            </form>

            <span className="conn-badge" data-state={connState}>
              ● {connState}
            </span>

            <ThemeToggle theme={theme} toggle={toggleTheme} />

            <span className="user-pill">
              <span className="avatar-dot">
                {role.slice(0, 2).toUpperCase()}
              </span>
              <span>{role}</span>
            </span>

            <button type="button" className="btn-mini" onClick={logout}>
              SIGN OUT
            </button>
          </div>
        </div>
      </header>

      <main className="container-xl py-4">
        {(msg || error) && (
          <div
            role="alert"
            className="banner-danger d-flex justify-content-between align-items-center mb-3"
          >
            <span>{msg || error}</span>
            <button type="button" className="btn-mini" onClick={refresh}>
              RETRY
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
          <p className="muted-copy">Connecting to Royal Archive…</p>
        )}
      </main>
    </div>
  );
}

function App() {
  const [role, enter] = useState(sessionStorage.role);
  const { theme, toggle } = useTheme();
  const location = useLocation();

  useEffect(() => {
    if (!role && location.pathname !== "/") {
      sessionStorage.intendedPath = location.pathname + location.search;
    }
  }, [role, location]);

  return role ? (
    <Desk
      role={role}
      theme={theme}
      toggleTheme={toggle}
      logout={() => {
        sessionStorage.clear();
        store.dispatch(selectionSlice.actions.reset());
        enter("");
      }}
    />
  ) : (
    <Login enter={enter} theme={theme} toggleTheme={toggle} />
  );
}

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <App />
    </HashRouter>
  </Provider>,
);
