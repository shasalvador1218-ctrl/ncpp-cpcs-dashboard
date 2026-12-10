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
  const [tab, setTab] = useState<Tab>("analytics");
  const [region, setRegion] = useState(defaultRegion);
  const [ask, setAsk] = useState<AskContext | null>(null);
  const regionLabel = REGION_OPTIONS.find(([c]) => c === region)?.[1] ?? region;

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
          <select value={region} onChange={(e) => setRegion(e.target.value)}>
            {REGION_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
      </div>

      {tab === "analytics" ? (
        <RegionalAnalytics key={region} supabase={supabase} regionCode={region} regionLabel={regionLabel}
          onAskNcpp={() => setAsk("analytics")} />
      ) : (
        <ExecutiveReview key={region} supabase={supabase} regionCode={region} regionLabel={regionLabel}
          role="executive" currentUser={{ name: validator?.full_name || validator?.email }}
          onAskNcpp={() => setAsk("executive")} />
      )}

      {ask && <AskNcppPanel context={ask} regionLabel={regionLabel} onClose={() => setAsk(null)} />}
    </div>
  );
}

/* --------------------------------------------------------------- Ask NCPP */

const PROMPTS: Record<AskContext, (r: string) => string[]> = {
  analytics: (r) => [
    `Why was ${r}'s latest CSOP report returned?`,
    `Which focus areas did ${r} cover most this year?`,
    `Which ${r} police stations reported a crime reduction?`,
    `How did ${r}'s Q3 CSOP compare with Q1?`,
  ],
  executive: (r) => [
    `Summarize ${r}'s CSOP performance this year`,
    `What changed between ${r}'s Q1 and Q3 CSOP reports?`,
    `Which ${r} programs could be shared as good practice?`,
    `Which community outcomes in ${r}'s reports need checking?`,
  ],
};

function AskNcppPanel({ context, regionLabel, onClose }: { context: AskContext; regionLabel: string; onClose: () => void }) {
  const [q, setQ] = useState("");
  return (
    <div className="ir-ask" role="dialog" aria-label="Ask NCPP" onClick={onClose}>
      <aside className="ir-ask__panel" onClick={(e) => e.stopPropagation()}>
        <header className="ir-ask__head">
          <div>
            <b>Ask NCPP</b>
            <small>{context === "executive" ? `Executive insights from ${regionLabel}'s CSOP reports` : `Answers drawn from ${regionLabel}'s CSOP reports`}</small>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="ir-ask__body">
          <p className="ir-ask__hint">Try asking:</p>
          {PROMPTS[context](regionLabel).map((p) => (
            <button type="button" key={p} className="ir-ask__chip" onClick={() => setQ(p)}>{p}</button>
          ))}
          <p className="ir-ask__note">Not connected yet: point the Ask button at your RAG API (main.py), sending the user's Supabase token.</p>
        </div>
        <form className="ir-ask__input" onSubmit={(e) => e.preventDefault()}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about the CSOP reports…" />
          <button type="submit" disabled={!q.trim()}>Ask</button>
        </form>
      </aside>
    </div>
  );
}
