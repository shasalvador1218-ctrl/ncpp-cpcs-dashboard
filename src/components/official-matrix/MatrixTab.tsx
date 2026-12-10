import { useMemo, useState } from "react";
import {
  QUARTERS,
  fmtDate,
  regionName,
  updateStatus,
  type OfficialReport,
  type Quarter,
  type ReportStatus,
  type Validator,
} from "../../lib/officialMatrixApi";

interface Props {
  validator: Validator;
  reports: OfficialReport[];
  loading: boolean;
  error: string | null;
  year: number;
  quarter: Quarter;
  onPeriodChange: (year: number, quarter: Quarter) => void;
  onChanged: () => void;
  onOpenReceipt: (report: OfficialReport) => void;
}

const STATUS_LABEL: Record<ReportStatus, string> = {
  for_review: "For review",
  uploaded: "Uploaded",
  returned: "Returned",
};
const PILL: Record<ReportStatus, string> = {
  for_review: "om-pill om-pill-rev",
  uploaded: "om-pill om-pill-up",
  returned: "om-pill om-pill-ret",
};

type Filter = "all" | ReportStatus;

function noteFor(r: OfficialReport): string {
  if (r.validator_comment) return r.validator_comment;
  if (r.status === "for_review") return "Awaiting validator.";
  if (r.status === "uploaded") return "Validated.";
  return "Returned to region.";
}

export default function MatrixTab({
  validator,
  reports,
  loading,
  error,
  year,
  quarter,
  onPeriodChange,
  onChanged,
  onOpenReceipt,
}: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);

  const uploaded = useMemo(() => reports.filter((r) => r.status === "uploaded"), [reports]);
  // One chip per region, even when several validators uploaded for it.
  const uploadedByRegion = useMemo(() => {
    const m = new Map<string, { latest: OfficialReport; count: number }>();
    for (const r of uploaded) {
      const cur = m.get(r.region_code);
      if (!cur) m.set(r.region_code, { latest: r, count: 1 });
      else {
        cur.count += 1;
        if (r.uploaded_at > cur.latest.uploaded_at) cur.latest = r;
      }
    }
    return Array.from(m.values());
  }, [uploaded]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: reports.length, for_review: 0, uploaded: 0, returned: 0 };
    for (const r of reports) c[r.status] += 1;
    return c;
  }, [reports]);
  const visible = useMemo(
    () => (filter === "all" ? reports : reports.filter((r) => r.status === filter)),
    [reports, filter],
  );
  const selected = reports.find((r) => r.id === selectedId) ?? null;

  const thisYear = new Date().getFullYear();
  const years = [thisYear - 2, thisYear - 1, thisYear, thisYear + 1];

  function select(r: OfficialReport) {
    setSelectedId(r.id);
    setComment(r.validator_comment ?? "");
    setActError(null);
  }

  async function act(status: ReportStatus) {
    if (!selected) return;
    if (status === "returned" && !comment.trim()) {
      setActError("Add a comment before returning the report to the region.");
      return;
    }
    setBusy(true);
    setActError(null);
    try {
      const updated = await updateStatus(selected.id, status, comment.trim() || null, validator);
      // Keep the report on screen after its status changes, instead of letting the
      // current filter (e.g. "For review") hide it.
      if (filter !== "all" && filter !== status) setFilter("all");
      setSelectedId(updated.id);
      onChanged();
      if (status === "uploaded") onOpenReceipt(updated);
    } catch (e) {
      setActError(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  function receiptCell(r: OfficialReport) {
    if (r.status !== "uploaded") return <span className="om-dash">—</span>;
    if (r.receipt_status === "sent") {
      return (
        <span className="om-sent">✓ Sent {r.receipt_sent_at ? fmtDate(r.receipt_sent_at) : ""}</span>
      );
    }
    return (
      <span className="om-unsent">
        {r.receipt_status === "failed" ? "Failed" : "Not sent"}{" "}
        <button
          type="button"
          className="om-link"
          onClick={(e) => {
            e.stopPropagation();
            onOpenReceipt(r);
          }}
        >
          {r.receipt_status === "failed" ? "Retry" : "Send"}
        </button>
      </span>
    );
  }

  return (
    <div className="om-grid">
      <div>
        <h2 className="om-h2">Official Matrix</h2>
        <p className="om-sub">Final, human-validated Community Service-Oriented Regional Report records.</p>

        <div className="om-card">
          <div className="om-label">
            REGIONS WITH UPLOADED REPORTS · {year} {quarter} ({uploadedByRegion.length})
          </div>
          {uploadedByRegion.length === 0 ? (
            <p className="om-muted">No region has an uploaded report for this period yet.</p>
          ) : (
            <div className="om-chips">
              {uploadedByRegion.map(({ latest, count }) => (
                <button
                  type="button"
                  className="om-region-chip"
                  key={latest.region_code}
                  title="Show this region's uploaded reports"
                  onClick={() => {
                    setFilter("uploaded");
                    select(latest);
                  }}
                >
                  <span className="om-check" aria-hidden="true">✓</span>
                  <b>{regionName(latest.region_code)}</b>
                  <i>{fmtDate(latest.uploaded_at)}</i>
                  {count > 1 && <span className="om-count">×{count}</span>}
                </button>
              ))}
            </div>
          )}
          <p className="om-muted">Each region on this list can receive an automatic confirmation email.</p>
        </div>

        <div className="om-tools">
          {(["all", "for_review", "uploaded", "returned"] as Filter[]).map((f) => (
            <button
              type="button"
              key={f}
              className={filter === f ? "om-chip on" : "om-chip"}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "All" : STATUS_LABEL[f]} ({counts[f]})
            </button>
          ))}
          <span className="om-period">
            <select
              aria-label="Year"
              value={year}
              onChange={(e) => onPeriodChange(Number(e.target.value), quarter)}
            >
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              aria-label="Quarter"
              value={quarter}
              onChange={(e) => onPeriodChange(year, e.target.value as Quarter)}
            >
              {QUARTERS.map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>
          </span>
        </div>

        {error && <p className="om-error" role="alert">{error}</p>}

        <div className="om-card om-table-card">
          <table className="om-table">
            <thead>
              <tr>
                <th>REGION</th>
                <th>REPORT</th>
                <th>DATE UPLOADED</th>
                <th>VALIDATOR</th>
                <th>STATUS</th>
                <th>NOTE</th>
                <th>AUTO-REPLY</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={7} className="om-muted">Loading…</td></tr>
              )}
              {!loading && visible.length === 0 && (
                <tr>
                  <td colSpan={7} className="om-muted">
                    {reports.length === 0
                      ? `No reports saved for ${year} ${quarter}.`
                      : `No ${filter === "all" ? "" : STATUS_LABEL[filter as ReportStatus].toLowerCase() + " "}reports. ${reports.length} report${reports.length > 1 ? "s are" : " is"} in other statuses.`}{" "}
                    {reports.length > 0 && filter !== "all" && (
                      <button type="button" className="om-link" onClick={() => setFilter("all")}>Show all</button>
                    )}
                  </td>
                </tr>
              )}
              {visible.map((r) => (
                <tr
                  key={r.id}
                  className={r.id === selectedId ? "sel" : ""}
                  onClick={() => select(r)}
                >
                  <td>{regionName(r.region_code)}</td>
                  <td title={r.file_name}>{r.report_type}</td>
                  <td>{fmtDate(r.uploaded_at)}</td>
                  <td>{r.validator_name ?? "—"}</td>
                  <td><span className={PILL[r.status]}>{STATUS_LABEL[r.status]}</span></td>
                  <td className="om-note">{noteFor(r)}</td>
                  <td>{receiptCell(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="om-card om-review">
        <div className="om-label">REVIEW PANEL</div>
        {!selected ? (
          <p className="om-muted">Select a region in the table to review its report.</p>
        ) : (
          <>
            <h3>
              {regionName(selected.region_code)} · {selected.report_type} · {selected.year} {selected.quarter}
            </h3>
            <dl className="om-kv">
              <dt>Date uploaded</dt><dd>{fmtDate(selected.uploaded_at)}</dd>
              <dt>Validator</dt><dd>{selected.validator_name ?? "—"}</dd>
              <dt>File</dt><dd>{selected.file_name}</dd>
              {Object.entries(selected.parsed_data).map(([k, v]) =>
                v ? (
                  <div className="om-kv-row" key={k}>
                    <dt>{k}</dt><dd>{v}</dd>
                  </div>
                ) : null,
              )}
            </dl>

            <div className="om-label">SUMMARY BY THE REGION</div>
            {selected.region_summary ? (
              <div className="om-summary">{selected.region_summary}</div>
            ) : (
              <div className="om-summary om-summary-pending">
                Summary pending AI review. It is drafted in the Intelligent Data Review tab and appears here once a validator approves it.
              </div>
            )}

            <div className="om-label">VALIDATOR COMMENT</div>
            <textarea
              className="om-textarea"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Add remarks here. Required when returning the report to the region."
            />
            {actError && <p className="om-error" role="alert">{actError}</p>}

            <div className="om-actions">
              <button
                type="button"
                className="om-btn-danger"
                disabled={busy || selected.status === "returned"}
                onClick={() => act("returned")}
              >
                RETURN TO REGION
              </button>
              <button
                type="button"
                className="om-btn-primary"
                disabled={busy || selected.status === "uploaded"}
                onClick={() => act("uploaded")}
              >
                MARK AS UPLOADED
              </button>
            </div>
            <p className="om-muted">
              Marking as uploaded opens the auto-reply preview. Nothing is emailed until you click Send.
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
