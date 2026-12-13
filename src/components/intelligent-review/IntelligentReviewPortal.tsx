// @ts-nocheck
// IntelligentReviewPortal.tsx
// Intelligent Data Review Tab — opened from the Dashboard Area (src/routes/index.tsx)
// after OfficialMatrixGate has verified the signed-in validator.
//
// Tabs: Analytics (RegionalAnalytics) and Executive Review (ExecutiveReview).
// The Ask NCPP button on both tabs opens the side panel below.
// Region codes come from the Official Matrix (R2, NCR, R13, ...); extract.py uses the same codes.

import { useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { REGIONS, type Validator } from "../../lib/officialMatrixApi";
import RegionalAnalytics from "./RegionalAnalytics";
import ExecutiveReview from "./ExecutiveReview";
import "./regionalAnalytics.css";

// Same region list and codes as the Official Matrix (official_reports.region_code).
const REGION_OPTIONS: [string, string][] = REGIONS.map((r) => [r.code, r.name]);

type Tab = "analytics" | "executive";
type AskContext = "analytics" | "executive";

interface Props {
  /** Provided by OfficialMatrixGate once the signed-in email is verified. */
  validator: Validator;
  /** Region shown first. */
  defaultRegion?: string;
}

export default function IntelligentReviewPortal({ validator, defaultRegion = "R2" }: Props) {
  // A Regional Office login sees only its own region; CPCS validators can pick any region.
  const lockedRegion = validator?.region_code ?? null;
  const regionOptions = lockedRegion ? REGION_OPTIONS.filter(([c]) => c === lockedRegion) : REGION_OPTIONS;
  const [tab, setTab] = useState<Tab>("analytics");
  const [region, setRegion] = useState(lockedRegion ?? defaultRegion);
  const [ask, setAsk] = useState<AskContext | null>(null);
  const regionLabel = REGION_OPTIONS.find(([c]) => c === region)?.[1] ?? region;
  const reviewRole = lockedRegion ? "regional" : "executive";

  return (
    <div className="ir">
      <div className="ir-bar">
        <div className="ir-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "analytics"}
            className={tab === "analytics" ? "ir-tab on" : "ir-tab"} onClick={() => setTab("analytics")}>
            Analytics
          </button>
          <button type="button" role="tab" aria-selected={tab === "executive"}
            className={tab === "executive" ? "ir-tab on" : "ir-tab"} onClick={() => setTab("executive")}>
            Executive Review
          </button>
        </div>
        <label className="ra-select ir-region">
          <span>Region</span>
          <select value={region} onChange={(e) => setRegion(e.target.value)} disabled={!!lockedRegion}
            title={lockedRegion ? "Your Regional Office account can only view its own region" : undefined}>
            {(regionOptions.length ? regionOptions : [[region, regionLabel]]).map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      {tab === "analytics" ? (
        <RegionalAnalytics key={region} supabase={supabase} regionCode={region} regionLabel={regionLabel}
          onAskNcpp={() => setAsk("analytics")} />
      ) : (
        <ExecutiveReview key={region} supabase={supabase} regionCode={region} regionLabel={regionLabel}
          role={reviewRole} currentUser={{ name: validator?.full_name || validator?.email }}
          onAskNcpp={() => setAsk("executive")} />
      )}

      {ask && <AskNcppPanel key={region} context={ask} regionCode={region} regionLabel={regionLabel} onClose={() => setAsk(null)} />}
    </div>
  );
}

/* --------------------------------------------------------------- Ask NCPP */
// Calls the ask-ncpp Edge Function (supabase/functions/ask-ncpp). Answers come only from
// the CSOP materials in the CPCS Google Drive folder shared with the region, and from the
// region's own CSOP reports. Nothing comes from the AI's general knowledge.

const PROMPTS: Record<AskContext, (r: string) => string[]> = {
  analytics: (r) => [
    `How often should the CSOP triumvirate meet?`,
    `What are the requirements for integrating CSOP into the POPS plan?`,
    `Why was ${r}'s latest CSOP report returned?`,
    `Which of ${r}'s programs this year were under Anti-drug?`,
    `What school safety activities are in our Q3 report?`,
    `Who signed our latest CSOP report?`,
  ],
  executive: (r) => [
    `What does the latest CSOP memorandum require from the regions?`,
    `What did ${r} report under PI 4 this year?`,
    `Which indicators did ${r} leave blank in its reports?`,
    `What is the submission status of ${r}'s CSOP reports this year?`,
  ],
};

type Source = { n: number; title: string; type: string; reference_no?: string; issued_date?: string; location?: string; link?: string };
type ReportItem = { kind: string; title: string; lines: string[]; source?: string };
type Reply = {
  question_id?: number; answer?: string | null; not_found?: boolean; sources?: Source[];
  report?: { period: string; items: ReportItem[]; mode: string } | null; error?: string;
};
type Turn = { q: string; reply?: Reply; loading?: boolean; feedback?: 1 | -1 };

async function askNcpp(body: Record<string, unknown>): Promise<Reply> {
  const { data, error } = await supabase.functions.invoke("ask-ncpp", { body });
  if (error) {
    let message = "Ask NCPP could not answer right now. Please try again.";
    try { message = (await error.context.json()).error ?? message; } catch { /* keep default */ }
    return { error: message };
  }
  return data as Reply;
}

// Report passages mark the words that matched the question with **…** (from the database search).
function Highlighted({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i} className="ir-hit">{p}</b> : p))}</>;
}

function replyAsText(t: Turn): string {
  const r = t.reply ?? {};
  const out = [`Question: ${t.q}`, ""];
  if (r.answer) out.push(r.answer, "");
  if (r.sources?.length) {
    out.push("Sources (CSOP materials):");
    r.sources.forEach((s) => out.push(`[${s.n}] ${s.type}: ${s.title}${s.reference_no ? ` (${s.reference_no})` : ""}${s.location ? `, ${s.location}` : ""}${s.link ? ` - ${s.link}` : ""}`));
    out.push("");
  }
  r.report?.items.forEach((it) => {
    out.push(`Your reports: ${it.title}`);
    it.lines.forEach((l) => out.push(`- ${l.replace(/\*\*(.+?)\*\*/g, "$1")}`));
    if (it.source) out.push(`  Source: ${it.source}`);
    out.push("");
  });
  return out.join("\n");
}

function Answer({ turn, onFeedback }: { turn: Turn; onFeedback: (v: 1 | -1) => void }) {
  const r = turn.reply;
  if (turn.loading || !r) return <div className="ir-msg ir-msg--bot ir-msg--loading">Searching the CSOP materials and your reports…</div>;
  if (r.error) return <div className="ir-msg ir-msg--bot ir-msg--error" role="alert">{r.error}</div>;
  const save = () => {
    const blob = new Blob([replyAsText(turn)], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ask_ncpp_${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="ir-msg ir-msg--bot">
      {r.answer && <p className={r.not_found ? "ir-msg__notfound" : "ir-msg__answer"}>{r.answer}</p>}

      {!!r.sources?.length && (
        <div className="ir-src">
          <span className="ir-src__head">Sources · CSOP materials</span>
          {r.sources.map((s) => (
            <a key={s.n} className="ir-src__card" href={s.link} target="_blank" rel="noopener noreferrer">
              <span className="ir-src__n">{s.n}</span>
              <span className="ir-src__body">
                <b>{s.title}</b>
                <small>{[s.type, s.reference_no, s.issued_date, s.location].filter(Boolean).join(" · ")}</small>
              </span>
              <span className="ir-src__open" aria-hidden>↗</span>
            </a>
          ))}
        </div>
      )}

      {!!r.report?.items?.length && (
        <div className="ir-rep">
          <span className="ir-src__head">Your reports · from the Official Matrix ({r.report.period})</span>
          {r.report.items.map((it, i) => (
            <div key={i} className="ir-rep__item">
              <b>{it.title}</b>
              {it.lines.length > 0 && (
                <ul>{it.lines.map((l, j) => <li key={j}>{it.kind === "passage" ? <>“<Highlighted text={l} />”</> : l}</li>)}</ul>
              )}
              {it.source && <small>Source: {it.source}</small>}
            </div>
          ))}
        </div>
      )}

      {r.question_id && (
        <div className="ir-msg__actions">
          <span>Helpful?</span>
          <button type="button" aria-pressed={turn.feedback === 1} className={turn.feedback === 1 ? "on" : ""} onClick={() => onFeedback(1)} aria-label="Helpful">👍</button>
          <button type="button" aria-pressed={turn.feedback === -1} className={turn.feedback === -1 ? "on" : ""} onClick={() => onFeedback(-1)} aria-label="Not helpful">👎</button>
          <button type="button" className="ir-msg__save" onClick={save}>Save answer</button>
        </div>
      )}
    </div>
  );
}

function AskNcppPanel({ context, regionCode, regionLabel, onClose }:
  { context: AskContext; regionCode: string; regionLabel: string; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const busy = turns.some((t) => t.loading);

  const send = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ("");
    setTurns((t) => [...t, { q: text, loading: true }]);
    const reply = await askNcpp({ question: text, region_code: regionCode });
    setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { q: text, reply } : x)));
  };

  const feedback = async (i: number, v: 1 | -1) => {
    const id = turns[i]?.reply?.question_id;
    if (!id) return;
    setTurns((t) => t.map((x, j) => (j === i ? { ...x, feedback: v } : x)));
    await askNcpp({ question_id: id, feedback: v });
  };

  return (
    <div className="ir-ask" role="dialog" aria-label="Ask NCPP" onClick={onClose}>
      <aside className="ir-ask__panel" onClick={(e) => e.stopPropagation()}>
        <header className="ir-ask__head">
          <div>
            <b>Ask NCPP</b>
            <small>Answers from CSOP materials shared with {regionLabel} and {regionLabel}'s own reports</small>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="ir-ask__body" aria-live="polite">
          {turns.length === 0 && (
            <>
              <p className="ir-ask__hint">Try asking:</p>
              {PROMPTS[context](regionLabel).map((p) => (
                <button type="button" key={p} className="ir-ask__chip" onClick={() => send(p)}>{p}</button>
              ))}
            </>
          )}
          {turns.map((t, i) => (
            <div key={i} className="ir-turn">
              <div className="ir-msg ir-msg--user">{t.q}</div>
              <Answer turn={t} onFeedback={(v) => feedback(i, v)} />
            </div>
          ))}
          <p className="ir-ask__note">
            Ask NCPP answers only from the CSOP materials in the CPCS Google Drive and your region's reports in the
            Official Matrix. Always check important details in the source.
          </p>
        </div>
        <form className="ir-ask__input" onSubmit={(e) => { e.preventDefault(); send(q); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about CSOP or your reports…" maxLength={1000} />
          <button type="submit" disabled={!q.trim() || busy}>{busy ? "…" : "Ask"}</button>
        </form>
      </aside>
    </div>
  );
}
