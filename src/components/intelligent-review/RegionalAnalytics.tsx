// @ts-nocheck
// RegionalAnalytics.tsx
// "Analytics" tab for the Intelligent Data Review → Regional Portal. CSOP reports only.
// Data: official_reports (Official Matrix) + idr_* tables filled by worker.py (see useRegionAnalytics.js).
// Usage:
//   <RegionalAnalytics supabase={supabase} regionCode="R2" regionLabel="Region II"
//                      onAskNcpp={() => openAskNcpp("analytics")} />
// Omit `supabase` to run on built-in sample data.

import { useEffect, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, LabelList, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useRegionAnalytics, QUARTERS } from "./useRegionAnalytics";
import "./regionalAnalytics.css";

const C = {
  ink: "#e8eef6",
  ink2: "#93a4b8",
  grid: "#1f3550",
  surface: "#0f2236",
  s1: "#338ced", // region
  s2: "#e76624", // national
  good: "#0aac23",
  warn: "#fbb315",
  crit: "#dc3c3d",
};
export const STATUS = {
  Uploaded: { color: C.good, icon: "✓" },
  "For review": { color: C.warn, icon: "◷" },
  Returned: { color: C.crit, icon: "↺" },
  Processing: { color: "#93a4b8", icon: "…" },
  "Parse error": { color: C.crit, icon: "!" },
};
const LEGEND_STATUSES = ["Uploaded", "For review", "Returned"];

const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString("en-PH"));
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "—";

/* ------------------------------------------------------------ pieces */

export function StatusPill({ status }) {
  const s = STATUS[status];
  if (!s) return <span className="ra-pill ra-pill--none"><em className="ra-pill__txt">Not submitted</em><b className="ra-pill__dash" aria-hidden>—</b></span>;
  return (
    <span className="ra-pill" style={{ "--pill": s.color }}>
      <span aria-hidden>{s.icon}</span> <em className="ra-pill__txt">{status}</em>
    </span>
  );
}

function Kpi({ label, value, sub }) {
  return (
    <div className="ra-kpi">
      <div className="ra-kpi__label">{label}</div>
      <div className="ra-kpi__value">{value}</div>
      {sub && <div className="ra-kpi__sub">{sub}</div>}
    </div>
  );
}

function Card({ title, subtitle, children, action, className = "" }) {
  return (
    <section className={`ra-card ${className}`}>
      <header className="ra-card__head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Segmented({ value, onChange, options, label }) {
  return (
    <div className="ra-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} className={o === value ? "is-on" : ""} onClick={() => onChange(o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

function ChartTip({ active, payload, label, unit = "" }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="ra-tip">
      <div className="ra-tip__title">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="ra-tip__row">
          <i style={{ background: p.color || p.fill }} />
          <span>{p.name}</span>
          <b>
            {p.value == null ? "—" : fmt(p.value)}
            {p.value != null ? unit : ""}
          </b>
        </div>
      ))}
    </div>
  );
}

function Legend({ items }) {
  return (
    <div className="ra-legend">
      {items.map((i) => (
        <span key={i.label}>
          <i style={{ background: i.color, borderRadius: i.line ? 1 : 3, height: i.line ? 2 : 10 }} />
          {i.icon && <em aria-hidden>{i.icon}</em>}
          {i.label}
        </span>
      ))}
    </div>
  );
}

const axis = { stroke: C.ink2, fontSize: 11, tickLine: false, axisLine: false };

/* -------------------------------------------------------------- main */

function QuarterCard({ q, selected, onSelect }) {
  const d = q.latest;
  const ok = d?.statusKey === "approved";
  return (
    <button className={`ra-qcard ${selected ? "is-sel" : ""} ${d ? "" : "is-empty"}`} onClick={onSelect}
      style={{ "--qc": d ? STATUS[d.status]?.color : "var(--ra-line)" }}>
      <div className="ra-qcard__top">
        <b>{q.quarter}</b>
        <StatusPill status={d?.status} />
      </div>
      {d ? (
        <>
          <dl>
            <div><dt>Submitted</dt><dd>{fmtDate(d.submitted_at)}</dd></div>
            <div><dt>Reviewed</dt><dd>{d.validated_at ? fmtDate(d.validated_at) : "Pending"}</dd></div>
            <div><dt>Programs</dt><dd>{ok ? fmt(q.programs) : "—"}</dd></div>
            <div><dt>Checks passed</dt><dd>{d.checksTotal ? `${d.checksPassed} of ${d.checksTotal}` : "—"}</dd></div>
          </dl>
          {q.history.length > 1 && (
            <div className="ra-qcard__hist">
              Resubmitted · v{q.history.length} ({q.returnedCount} return{q.returnedCount === 1 ? "" : "s"})
            </div>
          )}
          {d.validator_comment && <p className="ra-qcard__note">“{d.validator_comment}”</p>}
          {d.parseNote && <p className="ra-qcard__note ra-qcard__warn">{d.parseNote}</p>}
        </>
      ) : (
        <p className="ra-qcard__note">No CSOP report in the Official Matrix yet.</p>
      )}
    </button>
  );
}

function HBars({ rows, labelKey, valueKey = "programs", suffix = "prog.", onSelect }) {
  const max = Math.max(...rows.map((r) => r[valueKey]), 1);
  return (
    <ul className={`ra-hbars ${onSelect ? "ra-hbars--click" : ""}`}>
      {rows.map((r) => {
        const inner = (
          <>
            <span className="ra-hbars__label">{r[labelKey]}</span>
            <span className="ra-hbars__track">
              <span className={`ra-hbars__bar ${r[valueKey] ? "" : "is-zero"}`} style={{ width: `${(r[valueKey] / max) * 100}%` }} />
            </span>
            <span className="ra-hbars__val">{fmt(r[valueKey])}</span>
            <span className="ra-muted ra-hbars__meta">{suffix}</span>
          </>
        );
        return (
          <li key={r[labelKey]}>
            {onSelect ? (
              <button type="button" className="ra-hbars__row" onClick={() => onSelect(r)}
                aria-label={`Show ${r[valueKey]} program(s) under ${r[labelKey]}`}>
                {inner}
              </button>
            ) : inner}
          </li>
        );
      })}
    </ul>
  );
}

const ACC_STATUS = (s) => {
  const k = (s || "").toLowerCase();
  if (/complet|sustain|implement/.test(k)) return C.good;
  if (/ongoing|on-going|progress|partial/.test(k)) return C.warn;
  if (/delay|not started|terminat/.test(k)) return C.crit;
  return "#93a4b8";
};

function AccomplishmentsTable({ rows, showQuarter }) {
  return (
    <div className="ra-table-wrap">
      <table className="ra-table ra-acc">
        <thead>
          <tr>
            <th>Performance indicator</th><th>Accomplishment</th><th>City / area</th>
            <th>Key figure</th><th>Status</th>{showQuarter && <th>Qtr</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.upload_id}-${r.pi_no}-${r.item_no}`}>
              <td><span className="ra-pi">PI {r.pi_no}</span><div>{r.pi_label}</div></td>
              <td>
                <b>{r.program_name}</b>
                {r.implementing_unit && <div className="ra-muted">{r.implementing_unit}</div>}
                {r.accomplishment && r.accomplishment !== r.program_name && (
                  <details className="ra-acc__more">
                    <summary>Details</summary>
                    <p>{r.accomplishment}</p>
                    {r.means_of_verification && <p className="ra-muted">Means of verification: {r.means_of_verification}</p>}
                    {r.issues && !/^none/i.test(r.issues) && <p className="ra-muted">Issues: {r.issues}</p>}
                  </details>
                )}
              </td>
              <td className={r.location === "Region-wide" ? "ra-muted" : ""}>{r.location || "—"}</td>
              <td>{r.key_figure || <span className="ra-muted">—</span>}</td>
              <td>{r.status ? (
                <span className="ra-pill" style={{ "--pill": ACC_STATUS(r.status) }}><em className="ra-pill__txt">{r.status}</em></span>
              ) : "—"}</td>
              {showQuarter && <td>{r.quarter}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Program list modal, opened from "Programs by focus area" (kind="focus")
// or "Programs by City/Province" (kind="place").
function ProgramsModal({ kind, title, list = [], period, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const byPlace = kind === "place";
  const tags = (p) => (Array.isArray(p.focus_tags) && p.focus_tags.length ? p.focus_tags : [p.focus || "Unclassified"]);
  const empty = byPlace
    ? `No programs credited to ${title} in approved CSOP reports for this period.`
    : title === "Unclassified"
      ? "Every program in this period has a focus area."
      : `No programs under ${title} in approved CSOP reports for this period.`;
  return (
    <div className="ra-modal__backdrop" onClick={onClose}>
      <div className="ra-modal" role="dialog" aria-modal="true" aria-labelledby="ra-list-title" onClick={(e) => e.stopPropagation()}>
        <header className="ra-modal__head">
          <div>
            <h3 id="ra-list-title">{title}</h3>
            <p>{list.length} program{list.length === 1 ? "" : "s"} · {period}{byPlace ? " · by city / province" : " · by focus area"}</p>
          </div>
          <button type="button" className="ra-modal__close" onClick={onClose} aria-label="Close">×</button>
        </header>
        {list.length ? (
          <div className="ra-table-wrap ra-modal__body">
            <table className="ra-table">
              <thead>
                <tr>
                  <th>#</th><th>Program</th>
                  <th>{byPlace ? "Focus area" : "City / province"}</th>
                  <th>Implementing unit</th><th>Qtr</th><th className="ra-num">Page</th>
                </tr>
              </thead>
              <tbody>{list.map((p, i) => (
                <tr key={`${p.upload_id}-${i}`}>
                  <td className="ra-muted">{i + 1}</td>
                  <td><b>{p.name}</b></td>
                  <td>{byPlace
                    ? tags(p).map((t) => <span key={t} className="ra-tag">{t}</span>)
                    : p.province || "—"}</td>
                  <td className="ra-muted">{p.implementing_unit || "—"}</td>
                  <td>{p.quarter || "—"}</td>
                  <td className="ra-num">{p.page ?? "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <div className="ra-empty">{empty}</div>
        )}
      </div>
    </div>
  );
}

export default function RegionalAnalytics({ supabase, regionCode = "R2", regionLabel = "Region II", onAskNcpp }) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [quarter, setQuarter] = useState("All");
  const [tableView, setTableView] = useState(false);
  // program list modal: { kind: "focus" | "place", key: focus area or city / province name }
  const [listOpen, setListOpen] = useState(null);
  const openFocus = (r) => setListOpen({ kind: "focus", key: r.focus });
  const openPlace = (r) => setListOpen({ kind: "place", key: r.province });

  const { analytics: a, loading, error } = useRegionAnalytics({ supabase, regionCode, year, quarter });
  const shownQuarters = quarter === "All" ? QUARTERS : [quarter];

  return (
    <div className="ra-root">
      <div className="ra-filters">
        <div className="ra-filters__title">
          <h2>{regionLabel} · CSOP report analytics</h2>
          <p>From CSOP reports in the Official Matrix, read by the parser</p>
        </div>
        <div className="ra-filters__right">
          {onAskNcpp && (
            <button className="ra-ask" onClick={onAskNcpp} aria-label="Ask NCPP about your CSOP reports">
              <span className="ra-ask__spark" aria-hidden>
                <svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zm7 11l.9 2.6 2.6.9-2.6.9L19 20l-.9-2.6-2.6-.9 2.6-.9L19 13z"/></svg>
              </span>
              <span className="ra-ask__text">
                <b>Ask NCPP</b>
                <small>Get instant answers from your CSOP reports</small>
              </span>
              <span className="ra-ask__arrow" aria-hidden>→</span>
            </button>
          )}
          <div className="ra-filters__controls">
            <label className="ra-select">
              <span>Year</span>
              <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
                {[thisYear, thisYear - 1].map((y) => <option key={y}>{y}</option>)}
              </select>
            </label>
            <Segmented label="Quarter" value={quarter} onChange={setQuarter} options={["All", ...QUARTERS]} />
            <button className="ra-ghost" onClick={() => setTableView((v) => !v)}>
              {tableView ? "Chart view" : "Table view"}
            </button>
          </div>
        </div>
      </div>

      {error && <div className="ra-alert">Couldn't load analytics: {error.message}</div>}
      {loading && !a && <div className="ra-loading">Loading analytics…</div>}

      {a && (
        <>
          <div className="ra-kpis">
            <Kpi label="CSOP quarters validated" value={`${a.kpis.approved} of ${a.kpis.quartersInScope}`}
              sub={quarter === "All" ? `Marked Uploaded in the Official Matrix, ${year}` : `${quarter} ${year}`} />
            <Kpi label="Validated on first submission" value={`${a.kpis.firstPass} of ${a.kpis.decidedQuarters}`}
              sub="Decided quarters with no return" />
            <Kpi label="Median review time" value={a.kpis.medianTurnaround == null ? "—" : `${a.kpis.medianTurnaround} days`}
              sub="Upload → validator decision" />
            <Kpi label="Programs reported" value={fmt(a.kpis.programs)} sub="From approved CSOP reports" />
            <Kpi label="Stations with crime outcomes" value={fmt(a.kpis.stations)} sub="MPS / CPS named in reports" />
          </div>

          <Card title={`CSOP submissions · ${year}`} subtitle="Latest upload of each quarter — click a quarter to focus the page"
            action={<Legend items={LEGEND_STATUSES.map((k) => ({ label: k, color: STATUS[k].color, icon: STATUS[k].icon }))} />}>
            <div className="ra-qgrid">
              {a.quarters.map((q) => (
                <QuarterCard key={q.quarter} q={q} selected={quarter === q.quarter}
                  onSelect={() => setQuarter(quarter === q.quarter ? "All" : q.quarter)} />
              ))}
            </div>
          </Card>

          {tableView ? (
            <TablesView a={a} onFocusSelect={openFocus} onPlaceSelect={openPlace} />
          ) : (
            <div className="ra-grid">
              <Card title="Programs reported per quarter" subtitle="From the approved CSOP report of each quarter">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={a.perQuarter} margin={{ top: 18, right: 8, left: -18, bottom: 0 }} barCategoryGap="38%">
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="quarter" {...axis} />
                    <YAxis allowDecimals={false} {...axis} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: "rgba(147,164,184,.08)" }} />
                    <Bar dataKey="Programs" fill={C.s1} radius={[4, 4, 0, 0]}>
                      <LabelList dataKey="Programs" position="top" fill={C.ink} fontSize={12} formatter={(v) => (v ? v : "")} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </Card>

              <Card title="Median review time" subtitle="Days from upload to validator decision"
                action={<Legend items={[{ label: regionLabel, color: C.s1, line: true },
                  ...(a.hasBenchmark ? [{ label: "National median", color: C.s2, line: true }] : [])]} />}>
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart data={a.turnaround} margin={{ top: 8, right: 16, left: -18, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="quarter" {...axis} />
                    <YAxis allowDecimals={false} {...axis} />
                    <Tooltip content={<ChartTip unit=" d" />} cursor={{ stroke: C.ink2, strokeDasharray: "3 3" }} />
                    {a.hasBenchmark && (
                      <Line type="linear" dataKey="national" name="National median" stroke={C.s2} strokeWidth={2}
                        strokeDasharray="5 4" dot={false} activeDot={{ r: 5, stroke: C.surface, strokeWidth: 2 }} connectNulls />
                    )}
                    <Line type="linear" dataKey="region" name={regionLabel} stroke={C.s1} strokeWidth={2}
                      dot={{ r: 4, fill: C.s1, stroke: C.surface, strokeWidth: 2 }} activeDot={{ r: 6, stroke: C.surface, strokeWidth: 2 }} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </Card>

              <Card title="Programs by focus area"
                subtitle={`${quarter === "All" ? "All approved quarters" : `${quarter} ${year}`} · a program can count under more than one focus · click to see its programs`}>
                <HBars rows={a.byFocus} labelKey="focus" onSelect={openFocus} />
              </Card>

              <Card title="Programs by City/Province" subtitle="LGU or area each program is credited to · click to see its programs">
                {a.byProvince.length ? <HBars rows={a.byProvince} labelKey="province" onSelect={openPlace} /> : <Empty />}
              </Card>

              <Card title="Community outcomes"
                subtitle={a.accomplishments.length
                  ? "By performance indicator, from the Actual Accomplishment column of approved reports"
                  : "Counts the parser read from approved reports"}
                className={a.accomplishments.length ? "ra-card--full" : ""}>
                {a.accomplishments.length ? (
                  <AccomplishmentsTable rows={a.accomplishments} showQuarter={quarter === "All"} />
                ) : a.community.length ? (
                  <div className="ra-table-wrap">
                    <table className="ra-table">
                      <thead><tr><th>Measure</th>{shownQuarters.map((q) => <th key={q} className="ra-num">{q}</th>)}</tr></thead>
                      <tbody>{a.community.map((m) => (
                        <tr key={m.measure}>
                          <td>{m.measure}{m.needsCheck && <span className="ra-flag" title="Several different figures were found and summed — confirm with the report"> needs check</span>}</td>
                          {shownQuarters.map((q) => <td key={q} className="ra-num">{m.byQuarter[q] != null ? fmt(m.byQuarter[q]) : "—"}</td>)}
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <Empty />}
                <p className="ra-foot">“—” means the report gives no figure for that entry. Missing figures are never filled with 0.</p>
              </Card>

              <Card title="Reported crime outcomes" subtitle="By police station, as stated in approved reports">
                {a.crime.length ? (
                  <div className="ra-table-wrap">
                    <table className="ra-table">
                      <thead><tr><th>Station</th><th>Outcome</th><th className="ra-num">Value</th><th>Qtr</th></tr></thead>
                      <tbody>{a.crime.map((c, i) => (
                        <tr key={i}><td><b>{c.office}</b></td><td>{c.metric}</td><td className="ra-num">{c.value_text}</td><td>{c.quarter}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <Empty />}
                <p className="ra-foot">Will auto-populate from the submitted Regional Crime Assessment Report (RCAR) once RCAR is added to the portal.</p>
              </Card>
            </div>
          )}

          <div className="ra-grid ra-grid--wide">
            <Card title="CSOP upload history" subtitle={`${a.recent.length} upload(s), including resubmissions`}>
              <div className="ra-table-wrap">
                <table className="ra-table">
                  <thead>
                    <tr><th>Quarter</th><th>File</th><th>Uploaded</th><th>Status</th><th>Checks</th><th>Validator</th><th className="ra-num">Days</th><th>Comment</th></tr>
                  </thead>
                  <tbody>
                    {a.recent.map((d) => (
                      <tr key={d.id}>
                        <td><b>{d.quarter} {d.year}</b>{d.version > 1 && <div className="ra-muted">v{d.version}</div>}</td>
                        <td className="ra-muted">{d.file_name}</td>
                        <td>{fmtDate(d.submitted_at)}</td>
                        <td><StatusPill status={d.status} /></td>
                        <td className="ra-num">{d.checksTotal ? `${d.checksPassed}/${d.checksTotal}` : "—"}</td>
                        <td>{d.validator_name || "—"}</td>
                        <td className="ra-num">{d.turnaround ?? "—"}</td>
                        <td className="ra-muted">{d.validator_comment || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title="Returned — lessons to apply" subtitle="Validator notes and checks that did not pass">
              {a.returnedNotes.length ? (
                <ul className="ra-notes">
                  {a.returnedNotes.map((d) => (
                    <li key={d.id}>
                      <div className="ra-notes__head">
                        <StatusPill status={d.status} />
                        <b>CSOP · {d.quarter}</b>
                      </div>
                      <p>{d.validator_comment}</p>
                      {d.checks.filter((c) => c.result !== "PASS").map((c) => (
                        <p key={c.label} className="ra-muted">⚠ {c.label}: {c.result}</p>
                      ))}
                      <small>{d.validator_name || "System"} · {fmtDate(d.validated_at || d.submitted_at)}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="ra-empty ra-empty--good">✓ No returned CSOP reports in this period.</div>
              )}
            </Card>
          </div>

          {listOpen && (() => {
            const rows = listOpen.kind === "place" ? a.byProvince : a.byFocus;
            const row = rows.find((r) => (listOpen.kind === "place" ? r.province : r.focus) === listOpen.key);
            return (
              <ProgramsModal kind={listOpen.kind} title={listOpen.key} list={row?.list || []}
                onClose={() => setListOpen(null)}
                period={quarter === "All" ? `All approved quarters, ${year}` : `${quarter} ${year}`} />
            );
          })()}
        </>
      )}
    </div>
  );
}

function TablesView({ a, onFocusSelect, onPlaceSelect }) {
  return (
    <div className="ra-grid">
      <Card title="Per quarter">
        <table className="ra-table">
          <thead><tr><th>Quarter</th><th>Status</th><th className="ra-num">Programs</th><th className="ra-num">Stations</th><th className="ra-num">Review days</th></tr></thead>
          <tbody>{a.quarters.map((q, i) => (
            <tr key={q.quarter}><td>{q.quarter}</td><td><StatusPill status={q.latest?.status} /></td>
              <td className="ra-num">{q.programs}</td><td className="ra-num">{q.stations}</td>
              <td className="ra-num">{a.turnaround[i].region ?? "—"}</td></tr>
          ))}</tbody>
        </table>
      </Card>
      <Card title="Programs by focus area" subtitle="Click a focus area to see its programs">
        <table className="ra-table ra-table--click">
          <thead><tr><th>Focus area</th><th className="ra-num">Programs</th></tr></thead>
          <tbody>{a.byFocus.map((r) => (
            <tr key={r.focus} onClick={() => onFocusSelect(r)} tabIndex={0}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onFocusSelect(r))}
              aria-label={`Show ${r.programs} program(s) under ${r.focus}`}>
              <td><span className="ra-linklike">{r.focus}</span></td><td className="ra-num">{r.programs}</td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      <Card title="Programs by City/Province" subtitle="Click a city or province to see its programs">
        <table className="ra-table ra-table--click">
          <thead><tr><th>City / province</th><th className="ra-num">Programs</th></tr></thead>
          <tbody>{a.byProvince.map((r) => (
            <tr key={r.province} onClick={() => onPlaceSelect(r)} tabIndex={0}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPlaceSelect(r))}
              aria-label={`Show ${r.programs} program(s) in ${r.province}`}>
              <td><span className="ra-linklike">{r.province}</span></td><td className="ra-num">{r.programs}</td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      {a.indicatorSummary.length ? (
        <Card title="Community outcomes (total of approved quarters)" className="ra-card--full"
          subtitle="One row per performance indicator · figures are added only within the same unit · running totals (“as of …”) and counts of stations, barangays or groups use the latest / highest quarter, not the sum">
          <div className="ra-table-wrap">
            <table className="ra-table ra-pisum">
              <thead>
                <tr>
                  <th>Performance indicator</th>
                  {Object.keys(a.indicatorSummary[0].entriesByQuarter).map((q) => <th key={q} className="ra-num">{q}</th>)}
                  <th>Cities / areas covered</th><th>Reported figures (total)</th><th>Latest status</th>
                </tr>
              </thead>
              <tbody>{a.indicatorSummary.map((r) => (
                <tr key={r.pi_no} className={r.reported ? "" : "is-blank"}>
                  <td><span className="ra-pi">PI {r.pi_no}</span><div>{r.pi_label}</div></td>
                  {Object.entries(r.entriesByQuarter).map(([q, n]) => (
                    <td key={q} className="ra-num">{n ? n : <span className="ra-muted">—</span>}</td>
                  ))}
                  <td>{r.areas.length ? r.areas.join(", ") : <span className="ra-muted">—</span>}</td>
                  <td>{r.figures.length
                    ? r.figures.map((f) => <div key={f.unit}><b>{fmt(f.total)}</b> {f.unit}</div>)
                    : <span className="ra-muted">—</span>}</td>
                  <td>{r.reported
                    ? r.latestStatus.map((st) => (
                        <span key={st} className="ra-pill" style={{ "--pill": ACC_STATUS(st) }}><em className="ra-pill__txt">{st}</em></span>
                      ))
                    : <span className="ra-pill ra-pill--none"><em className="ra-pill__txt">Not reported</em></span>}
                    {r.reported && r.latestQuarter && <div className="ra-muted">{r.latestQuarter}</div>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="ra-foot">“—” means nothing was reported for that indicator or quarter. Missing figures are never filled with 0.</p>
        </Card>
      ) : (
        <Card title="Community outcomes (total of approved quarters)">
          <table className="ra-table">
            <thead><tr><th>Measure</th><th className="ra-num">Total</th></tr></thead>
            <tbody>{a.community.map((m) => (<tr key={m.measure}><td>{m.measure}</td><td className="ra-num">{fmt(m.total)}</td></tr>))}</tbody>
          </table>
          {!a.community.length && <Empty />}
        </Card>
      )}
    </div>
  );
}

const Empty = () => <div className="ra-empty">Nothing from approved CSOP reports for this filter yet.</div>;
