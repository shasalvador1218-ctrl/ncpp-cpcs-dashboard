// @ts-nocheck
// ExecutiveReview.tsx
// "Executive Review" tab in the Intelligent Data Review portal. CSOP reports only.
//
// - Executives (role="executive") pick a region's validated (Uploaded) CSOP report, read the
//   summary, parsed programs, crime and community outcomes, and post a decision with feedback.
// - Regional users (role="regional") see the same thread read-mostly and can
//   reply when an executive asks for clarification.
//
// Usage:
//   <ExecutiveReview supabase={supabase} regionCode="R2" regionLabel="Region II"
//                    role="executive" currentUser={{ name: "Dir. A. Reyes" }}
//                    onAskNcpp={() => openAskNcpp({ context: "executive" })} />
// Omit `supabase` to run on sample data. Omit `role` to show a role switch (preview only).
//
// Supabase table (adjust names to your schema):
//   executive_feedback
//     id, document_id uuid references official_reports(id), region_code,
//     author_name, author_role ('executive'|'regional'),
//     decision ('Commended'|'Acknowledged'|'Needs clarification'|null for replies),
//     comment, created_at
// RLS: executives INSERT/SELECT all regions; regional users SELECT their region_code
// and INSERT only author_role='regional' rows on their own region's documents.

import { useEffect, useMemo, useState } from "react";
import { useRegionAnalytics, QUARTERS } from "./useRegionAnalytics";
import "./regionalAnalytics.css";

const DECISIONS = {
  Commended: { color: "#0aac23", icon: "★" },
  Acknowledged: { color: "#338ced", icon: "✓" },
  "Needs clarification": { color: "#fbb315", icon: "?" },
};
const FEEDBACK_TABLE = "executive_feedback";

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "—";
const fmtTime = (d) =>
  new Date(d).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const fmt = (n) => Number(n || 0).toLocaleString("en-PH");

/* ---------------------------------------------------------- sample feedback */
function sampleFeedback(docs) {
  const out = [];
  const up = docs;
  if (up[0]) out.push({ id: "f1", document_id: up[0].id, author_name: "Dir. A. Reyes", author_role: "executive",
    decision: "Commended", comment: "Strong coverage of school-based programs. Please share the activity design with other regions.",
    created_at: new Date(Date.now() - 6 * 864e5).toISOString() });
  if (up[1]) {
    out.push({ id: "f2", document_id: up[1].id, author_name: "Dir. A. Reyes", author_role: "executive",
      decision: "Needs clarification", comment: "Basco MPS shows a zero-crime record here but a crime reduction in Q1. Can you confirm which applies?",
      created_at: new Date(Date.now() - 3 * 864e5).toISOString() });
    out.push({ id: "f3", document_id: up[1].id, author_name: "Region II focal", author_role: "regional",
      decision: null, comment: "Both are correct: Basco MPS had a 12% reduction in Q1 and no recorded crimes in Q2. We will state the period in the next report.",
      created_at: new Date(Date.now() - 2 * 864e5).toISOString() });
  }
  if (up[2]) out.push({ id: "f4", document_id: up[2].id, author_name: "Asec. L. Gomez", author_role: "executive",
    decision: "Acknowledged", comment: "Noted. No further action.", created_at: new Date(Date.now() - 864e5).toISOString() });
  return out;
}

function summaryFor(doc, programs, crime, community) {
  // Built from the parsed rows. Swap for the stored AI draft once it is saved and approved.
  if (!programs.length) return "No programs were read from this report.";
  const focus = [...new Set(programs.map((p) => p.focus))];
  const prov = [...new Set(programs.map((p) => p.province).filter(Boolean))];
  const top = [...community].sort((x, y) => y.value - x.value).slice(0, 2)
    .map((c) => `${fmt(c.value)} ${c.measure.toLowerCase()}`);
  return `The region reported ${programs.length} program${programs.length > 1 ? "s" : ""} in its CSOP report for ${doc.quarter} ${doc.year}` +
    `${prov.length ? ` across ${prov.join(", ")}` : ""}, covering ${focus.join(", ")}.` +
    `${crime.length ? ` ${crime.length} crime outcome${crime.length > 1 ? "s were" : " was"} stated by ${new Set(crime.map((c) => c.office)).size} station(s).` : ""}` +
    `${top.length ? ` Community outcomes include ${top.join(" and ")}.` : ""}`;
}

/* ------------------------------------------------------------------- pieces */
function DecisionPill({ decision }) {
  const d = DECISIONS[decision];
  if (!d) return <span className="ra-pill ra-pill--none">Awaiting review</span>;
  return (
    <span className="ra-pill" style={{ "--pill": d.color }}>
      <span aria-hidden>{d.icon}</span> {decision}
    </span>
  );
}

/* --------------------------------------------------------------------- main */
export default function ExecutiveReview({
  supabase, regionCode = "R2", regionLabel = "Region II", role: fixedRole, currentUser, onAskNcpp,
}) {
  const year = new Date().getFullYear();
  const [role, setRole] = useState(fixedRole || "executive");
  const [quarter, setQuarter] = useState("All");
  const [selId, setSelId] = useState(null);
  const [feedback, setFeedback] = useState([]);
  const [decision, setDecision] = useState("Acknowledged");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);

  const { data: raw, loading, error } = useRegionAnalytics({ supabase, regionCode, year, quarter: "All" });

  const docs = useMemo(
    () =>
      (raw?.documents ?? [])
        .filter((d) => d.statusKey === "approved")
        .sort((a, b) => new Date(b.submitted_at) - new Date(a.submitted_at)),
    [raw]
  );

  // load feedback
  useEffect(() => {
    if (!raw) return;
    if (!supabase) return setFeedback(sampleFeedback(docs));
    supabase
      .from(FEEDBACK_TABLE)
      .select("*")
      .eq("region_code", regionCode)
      .order("created_at")
      .then(({ data, error }) => (error ? setErr(error) : setFeedback(data ?? [])));
  }, [raw, supabase, regionCode, docs]);

  const threadOf = (id) => feedback.filter((f) => f.document_id === id);
  const latestDecision = (id) =>
    [...threadOf(id)].reverse().find((f) => f.author_role === "executive")?.decision ?? null;

  const filtered = docs.filter((d) => quarter === "All" || d.quarter === quarter);
  const sel = docs.find((d) => d.id === selId) ?? filtered[0] ?? null;
  const selPrograms = sel ? (raw?.programs ?? []).filter((p) => p.upload_id === sel.id) : [];
  const selCrime = sel ? (raw?.crime ?? []).filter((c) => c.upload_id === sel.id) : [];
  const selCommunity = sel ? (raw?.community ?? []).filter((c) => c.upload_id === sel.id) : [];
  const thread = sel ? threadOf(sel.id) : [];
  const lastExec = [...thread].reverse().find((f) => f.author_role === "executive");
  const regionCanReply = role === "regional" && lastExec?.decision === "Needs clarification";

  const counts = {
    total: docs.length,
    pending: docs.filter((d) => !latestDecision(d.id)).length,
    clarify: docs.filter((d) => latestDecision(d.id) === "Needs clarification").length,
    commended: docs.filter((d) => latestDecision(d.id) === "Commended").length,
  };

  // The region's email is sent by the database trigger a moment after the feedback is saved.
  // Re-read a feedback row so its email status ("Emailed to …" / "Email failed") shows up.
  async function refreshRow(id) {
    if (!supabase) return;
    const { data } = await supabase.from(FEEDBACK_TABLE).select("*").eq("id", id).maybeSingle();
    if (data) setFeedback((list) => list.map((x) => (x.id === id ? data : x)));
    return data;
  }
  function watchEmail(id) {
    [2500, 6000, 12000].forEach((ms) => setTimeout(() => void refreshRow(id), ms));
  }
  async function retryEmail(id) {
    setFeedback((list) => list.map((x) => (x.id === id ? { ...x, email_status: "sending", email_error: null } : x)));
    const { error } = await supabase.functions.invoke("notify-region-feedback", { body: { feedback_id: id, retry: true } });
    if (error) { try { console.warn((await error.context.json()).error); } catch { /* ignore */ } }
    await refreshRow(id);
  }

  async function submit() {
    if (!sel || !draft.trim()) return;
    const row = {
      document_id: sel.id,
      region_code: regionCode,
      author_name: currentUser?.name || (role === "executive" ? "Executive reviewer" : `${regionLabel} focal`),
      author_role: role,
      decision: role === "executive" ? decision : null,
      comment: draft.trim(),
      created_at: new Date().toISOString(),
    };
    setSaving(true);
    setErr(null);
    try {
      if (supabase) {
        const { data, error } = await supabase.from(FEEDBACK_TABLE).insert(row).select().single();
        if (error) throw error;
        setFeedback((f) => [...f, data]);
        if (data.author_role === "executive") watchEmail(data.id);
      } else {
        setFeedback((f) => [...f, { ...row, id: `local-${Date.now()}` }]);
      }
      setDraft("");
    } catch (e) {
      setErr(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ra-root">
      <div className="ra-filters">
        <div className="ra-filters__title">
          <h2>{regionLabel} · CSOP executive review</h2>
          <p>
            {role === "executive"
              ? "Review approved CSOP reports and send feedback to the region"
              : "Feedback from executives on your CSOP reports"}
          </p>
        </div>
        <div className="ra-filters__right">
          {onAskNcpp && (
            <button className="ra-ask" onClick={onAskNcpp} aria-label="Ask NCPP about this region's CSOP reports">
              <span className="ra-ask__spark" aria-hidden>
                <svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zm7 11l.9 2.6 2.6.9-2.6.9L19 20l-.9-2.6-2.6-.9 2.6-.9L19 13z"/></svg>
              </span>
              <span className="ra-ask__text">
                <b>Ask NCPP</b>
                <small>{role === "executive" ? "Get quick insights before you review" : "Get instant answers from your CSOP reports"}</small>
              </span>
              <span className="ra-ask__arrow" aria-hidden>→</span>
            </button>
          )}
        <div className="ra-filters__controls">
          {!fixedRole && (
            <div className="ra-seg" role="group" aria-label="Viewing as">
              {["executive", "regional"].map((r) => (
                <button key={r} className={r === role ? "is-on" : ""} onClick={() => setRole(r)}>
                  {r === "executive" ? "Executive view" : "Regional view"}
                </button>
              ))}
            </div>
          )}
          <div className="ra-seg" role="group" aria-label="Quarter">
            {["All", ...QUARTERS].map((q) => (
              <button key={q} className={q === quarter ? "is-on" : ""} onClick={() => setQuarter(q)}>{q}</button>
            ))}
          </div>
        </div>
        </div>
      </div>

      {(error || err) && <div className="ra-alert">Something went wrong: {(error || err).message}</div>}
      {loading && !raw && <div className="ra-loading">Loading reports…</div>}

      {raw && (
        <>
          <div className="ra-kpis ra-kpis--4">
            <div className="ra-kpi"><div className="ra-kpi__label">Approved CSOP reports</div><div className="ra-kpi__value">{counts.total}</div><div className="ra-kpi__sub">Available for executive review</div></div>
            <div className="ra-kpi"><div className="ra-kpi__label">Awaiting review</div><div className="ra-kpi__value">{counts.pending}</div><div className="ra-kpi__sub">No executive feedback yet</div></div>
            <div className="ra-kpi"><div className="ra-kpi__label">Needs clarification</div><div className="ra-kpi__value">{counts.clarify}</div><div className="ra-kpi__sub">Region response requested</div></div>
            <div className="ra-kpi"><div className="ra-kpi__label">Commended</div><div className="ra-kpi__value">{counts.commended}</div><div className="ra-kpi__sub">Flagged as good practice</div></div>
          </div>

          <div className="er-layout">
            {/* report list */}
            <section className="ra-card er-list">
              <header className="ra-card__head"><div><h3>CSOP reports</h3><p>{filtered.length} in view</p></div></header>
              {filtered.length ? (
                <ul>
                  {filtered.map((d) => {
                    const n = threadOf(d.id).length;
                    return (
                      <li key={d.id}>
                        <button className={sel?.id === d.id ? "is-on" : ""} onClick={() => setSelId(d.id)}>
                          <div className="er-list__top">
                            <b>CSOP · {d.quarter} {d.year}</b>
                            {n > 0 && <span className="er-count">{n}</span>}
                          </div>
                          <DecisionPill decision={latestDecision(d.id)} />
                          <small>Validated {fmtDate(d.validated_at)} · {d.validator_name}</small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="ra-empty">No approved CSOP reports for this filter.</div>
              )}
            </section>

            {/* detail */}
            {sel ? (
              <section className="ra-card er-detail">
                <header className="ra-card__head">
                  <div>
                    <h3>CSOP · {sel.quarter} {sel.year}</h3>
                    <p>{sel.file_name} · submitted {fmtDate(sel.submitted_at)} · validated by {sel.validator_name}</p>
                  </div>
                  <DecisionPill decision={latestDecision(sel.id)} />
                </header>

                <div className="er-block">
                  <h4>Report summary</h4>
                  <p>{summaryFor(sel, selPrograms, selCrime, selCommunity)}</p>
                  {sel.validator_comment && <p className="ra-muted">Validator note: {sel.validator_comment}</p>}
                </div>

                <div className="er-block">
                  <h4>Programs reported ({selPrograms.length})</h4>
                  <div className="ra-table-wrap">
                    <table className="ra-table">
                      <thead><tr><th>Program</th><th>Focus area</th><th>Province</th><th className="ra-num">Page</th></tr></thead>
                      <tbody>
                        {selPrograms.map((p, i) => (
                          <tr key={i}>
                            <td>{p.name}</td><td>{p.focus}</td><td>{p.province || "—"}</td>
                            <td className="ra-num">{p.page ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="er-block er-split">
                  <div>
                    <h4>Crime outcomes ({selCrime.length})</h4>
                    {selCrime.length ? (
                      <ul className="er-facts">{selCrime.map((c, i) => (
                        <li key={i}><b>{c.office}</b><span>{c.metric}</span><em>{c.value_text}</em></li>
                      ))}</ul>
                    ) : <p className="ra-muted">None stated in this report.</p>}
                  </div>
                  <div>
                    <h4>Community outcomes ({selCommunity.length})</h4>
                    {selCommunity.length ? (
                      <ul className="er-facts">{selCommunity.map((c, i) => (
                        <li key={i}><span>{c.measure}{c.needs_check ? " · needs check" : ""}</span><em>{fmt(c.value)}</em></li>
                      ))}</ul>
                    ) : <p className="ra-muted">None stated in this report.</p>}
                  </div>
                </div>

                <div className="er-block">
                  <h4>Feedback</h4>
                  {thread.length ? (
                    <ul className="er-thread">
                      {thread.map((f) => (
                        <li key={f.id} className={f.author_role === "regional" ? "is-region" : ""}>
                          <div className="er-thread__head">
                            <b>{f.author_name}</b>
                            <span className="ra-muted">{f.author_role === "executive" ? "Executive" : regionLabel}</span>
                            {f.decision && <DecisionPill decision={f.decision} />}
                            <span className="ra-muted er-thread__time">{fmtTime(f.created_at)}</span>
                          </div>
                          <p>{f.comment}</p>
                          {f.author_role === "executive" && supabase && (
                            <EmailStatus f={f} regionLabel={regionLabel} onRetry={() => void retryEmail(f.id)} />
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="ra-empty">No feedback yet.</div>
                  )}

                  {role === "executive" && (
                    <div className="er-compose">
                      <div className="er-decisions" role="radiogroup" aria-label="Decision">
                        {Object.entries(DECISIONS).map(([k, v]) => (
                          <button key={k} role="radio" aria-checked={decision === k}
                            className={decision === k ? "is-on" : ""} style={{ "--pill": v.color }}
                            onClick={() => setDecision(k)}>
                            <span aria-hidden>{v.icon}</span> {k}
                          </button>
                        ))}
                      </div>
                      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3}
                        placeholder={`Feedback to ${regionLabel}…`} />
                      <div className="er-compose__foot">
                        <span className="ra-muted">Visible to {regionLabel} and CPCS validators · {regionLabel} is notified by email</span>
                        <button className="er-send" disabled={!draft.trim() || saving} onClick={submit}>
                          {saving ? "Sending…" : "Send feedback"}
                        </button>
                      </div>
                    </div>
                  )}

                  {regionCanReply && (
                    <div className="er-compose">
                      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3}
                        placeholder="Reply with the clarification requested…" />
                      <div className="er-compose__foot">
                        <span className="ra-muted">Your reply goes to the executive reviewer</span>
                        <button className="er-send" disabled={!draft.trim() || saving} onClick={submit}>
                          {saving ? "Sending…" : "Send reply"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            ) : (
              <section className="ra-card"><div className="ra-empty">Select a report to review.</div></section>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------- email status line */
function EmailStatus({ f, regionLabel, onRetry }) {
  const st = f.email_status;
  if (!st || st === "skipped") return null;
  if (st === "pending" || st === "sending") return <div className="er-mail">✉ Emailing {regionLabel}…</div>;
  if (st === "sent") {
    return (
      <div className="er-mail is-sent" title={f.email_to ?? ""}>
        ✉ Emailed to {regionLabel}{f.email_to ? ` (${f.email_to})` : ""} · {fmtTime(f.email_sent_at)}
      </div>
    );
  }
  return (
    <div className="er-mail is-failed" role="alert">
      ⚠ Email not sent{f.email_error ? `: ${f.email_error}` : ""}
      <button type="button" onClick={onRetry}>Retry</button>
    </div>
  );
}
