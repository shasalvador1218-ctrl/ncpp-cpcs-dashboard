import { useRef, useState } from "react";
import {
  QUARTERS,
  REGIONS,
  REPORT_TYPES,
  findDuplicateByHash,
  findExistingForPeriod,
  regionName,
  saveReport,
  type OfficialReport,
  type Quarter,
  type ReportStatus,
  type Validator,
} from "../../lib/officialMatrixApi";
import { parseReport, type ParsedReport } from "../../lib/parseReport";

interface Props {
  validator: Validator;
  defaultYear: number;
  defaultQuarter: Quarter;
  onSaved: (report: OfficialReport) => void;
}

type CheckState = "pass" | "fail" | "warn";
interface Check {
  id: string;
  label: string;
  state: CheckState;
  detail: string;
}

interface Selection {
  regionCode: string;
  reportType: string;
  year: number;
  quarter: Quarter;
}

function buildChecks(
  parsed: ParsedReport,
  sel: Selection,
  dup: OfficialReport | null,
  existing: OfficialReport[],
): Check[] {
  const unreadable = parsed.textLength === 0;
  const notFound = unreadable
    ? "No readable text in the file (scanned?). Verify manually."
    : "Not found in the document. Verify manually.";

  const compare = <T,>(
    id: string,
    label: string,
    found: T | undefined,
    expected: T,
    show: (v: T) => string,
  ): Check => {
    if (found === undefined) return { id, label, state: "warn", detail: notFound };
    if (found === expected) return { id, label, state: "pass", detail: "" };
    return {
      id,
      label,
      state: "fail",
      detail: `Document says ${show(found)}, you selected ${show(expected)}.`,
    };
  };

  const checks: Check[] = [
    compare("type", "Report type matches the document", parsed.reportType, sel.reportType, (v) => v),
    compare("region", "Region matches the document", parsed.regionCode, sel.regionCode, regionName),
    compare("year", "Year in the document matches the selected year", parsed.year, sel.year, String),
    compare("quarter", "Quarter in the document matches the selected quarter", parsed.quarter, sel.quarter, (v) => v),
    dup
      ? {
          id: "dup",
          label: "No duplicate file found",
          state: "fail",
          detail: `This exact file is already saved for ${regionName(dup.region_code)} ${dup.year} ${dup.quarter}.`,
        }
      : { id: "dup", label: "No duplicate file found", state: "pass", detail: "" },
  ];

  if (existing.length > 0) {
    const by = Array.from(new Set(existing.map((e) => e.validator_name ?? "unknown validator"))).join(", ");
    checks.push({
      id: "existing",
      label: `${existing.length} upload${existing.length > 1 ? "s" : ""} already in the matrix for this period`,
      state: "warn",
      detail: `By ${by}. Saving adds this as a new entry; earlier uploads stay in the list.`,
    });
  }
  return checks;
}

const STEPS = ["Choose file", "Parse and check", "Review details", "Save to matrix"];

export default function UploadTab({ validator, defaultYear, defaultQuarter, onSaved }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [regionCode, setRegionCode] = useState("");
  const [reportType, setReportType] = useState<string>("CSOP");
  const [year, setYear] = useState(defaultYear);
  const [quarter, setQuarter] = useState<Quarter>(defaultQuarter);

  const [step, setStep] = useState(1);
  const [parsed, setParsed] = useState<ParsedReport | null>(null);
  const [checks, setChecks] = useState<Check[]>([]);
  const [office, setOffice] = useState("");
  const [reportDate, setReportDate] = useState("");
  const [comment, setComment] = useState("");
  const [saveAs, setSaveAs] = useState<ReportStatus>("uploaded");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const [override, setOverride] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);

  const thisYear = new Date().getFullYear();
  const years = [thisYear - 2, thisYear - 1, thisYear, thisYear + 1];
  const failed = checks.filter((c) => c.state === "fail");
  // A duplicate file can never be saved. A region/type/year/quarter mismatch can be
  // saved if the validator confirms they checked the document (the reader can misread).
  const dupFailed = failed.some((c) => c.id === "dup");
  const mismatchFailed = failed.some((c) => c.id !== "dup");
  const blocked = dupFailed || (mismatchFailed && !override);

  function reset() {
    setFile(null);
    setParsed(null);
    setChecks([]);
    setOffice("");
    setReportDate("");
    setComment("");
    setSaveAs("uploaded");
    setOverride(false);
    setShowBlocked(false);
    setError(null);
    setStep(1);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function handleParse() {
    setError(null);
    if (!file) return setError("Choose a PDF or DOCX file first.");
    if (!regionCode) return setError("Select the region this report is from.");

    setStep(2);
    try {
      setProgress("Reading the document…");
      const p = await parseReport(file, setProgress);
      const [dup, existing] = await Promise.all([
        findDuplicateByHash(p.hash),
        findExistingForPeriod(regionCode, reportType, year, quarter),
      ]);
      const built = buildChecks(p, { regionCode, reportType, year, quarter }, dup, existing);
      setParsed(p);
      setChecks(built);
      setOverride(false);
      // Tell the validator right away why saving is blocked.
      setShowBlocked(built.some((c) => c.state === "fail"));
      setOffice(p.reportingOffice);
      setReportDate(p.dateOfReport);
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the file.");
      setStep(1);
    } finally {
      setProgress("");
    }
  }

  async function handleSave() {
    if (!file || !parsed) return;
    if (blocked) {
      setShowBlocked(true);
      return;
    }
    if (saveAs === "returned" && !comment.trim()) {
      return setError("Add a comment explaining why the report is returned.");
    }
    setError(null);
    setStep(4);
    try {
      const saved = await saveReport({
        file,
        hash: parsed.hash,
        regionCode,
        reportType,
        year,
        quarter,
        parsedData: { "Reporting office": office, "Date of report": reportDate },
        status: saveAs,
        comment: comment.trim() || null,
        validator,
      });
      reset();
      onSaved(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Saving failed.");
      setStep(3);
    }
  }

  return (
    <div>
      <ol className="om-steps" aria-label="Upload progress">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const cls = n < step ? "done" : n === step ? "cur" : "";
          return (
            <li key={label} className={`om-step ${cls}`}>
              <span className="om-dot">{n < step ? "✓" : n}</span>
              {label}
            </li>
          );
        })}
      </ol>

      {error && <p className="om-error" role="alert">{error}</p>}

      {step <= 2 && (
        <div className="om-card">
          <div className="om-label">UPLOAD REGIONAL REPORT</div>
          <div className="om-upload-grid">
            <label className="om-drop">
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.docx"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <span>{file ? file.name : "Choose a PDF or DOCX file"}</span>
            </label>

            <div>
              <label className="om-label" htmlFor="om-region">REGION</label>
              <select id="om-region" className="om-field" value={regionCode} onChange={(e) => setRegionCode(e.target.value)}>
                <option value="">Select region</option>
                {REGIONS.map((r) => (
                  <option key={r.code} value={r.code}>{r.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="om-label" htmlFor="om-type">REPORT TYPE</label>
              <select id="om-type" className="om-field" value={reportType} onChange={(e) => setReportType(e.target.value)}>
                {REPORT_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="om-label" htmlFor="om-year">PERIOD</label>
              <div className="om-pair">
                <select id="om-year" className="om-field" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                  {years.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <select aria-label="Quarter" className="om-field" value={quarter} onChange={(e) => setQuarter(e.target.value as Quarter)}>
                  {QUARTERS.map((q) => (
                    <option key={q} value={q}>{q}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="om-upload-foot">
            <p className="om-muted">
              The document is parsed and checked (type, region, year, quarter, duplicates) before review.
            </p>
            <button type="button" className="om-btn-primary" onClick={handleParse} disabled={step === 2}>
              {step === 2 ? "CHECKING…" : "PARSE AND CHECK"}
            </button>
            {step === 2 && progress && (
              <p className="om-muted" role="status" aria-live="polite">
                {progress} Scanned files are read from the first 3 pages and can take a few seconds per page.
              </p>
            )}
          </div>
        </div>
      )}

      {step >= 3 && parsed && file && (
        <div className="om-upload-review">
          <div>
            <div className="om-card">
              <div className="om-label">DOCUMENT</div>
              <div className="om-file">
                <div className="om-file-icon">{file.name.toLowerCase().endsWith(".pdf") ? "PDF" : "DOC"}</div>
                <div>
                  <div className="om-file-name">{file.name}</div>
                  <div className="om-muted">
                    {(file.size / 1024).toFixed(0)} KB · SHA-256: {parsed.hash.slice(0, 4)}…{parsed.hash.slice(-4)}
                  </div>
                </div>
              </div>
              <dl className="om-kv">
                <dt>Region</dt><dd>{regionName(regionCode)}</dd>
                <dt>Report type</dt><dd>{reportType}</dd>
                <dt>Period</dt><dd>{year} · {quarter}</dd>
              </dl>
            </div>

            <div className="om-card om-gap">
              <div className="om-label">AUTOMATIC CHECKS</div>
              <ul className="om-checks">
                {checks.map((c) => (
                  <li key={c.id}>
                    <span className={`om-check-icon ${c.state}`} aria-hidden="true">
                      {c.state === "pass" ? "✓" : c.state === "fail" ? "✕" : "!"}
                    </span>
                    <span>
                      {c.label}
                      {c.detail && <em className="om-detail"> {c.detail}</em>}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="om-muted">A failed check blocks saving. A warning needs your own verification.</p>
            </div>
          </div>

          <div className="om-card">
            <div className="om-label">REVIEW PARSED DETAILS</div>
            <div className="om-two">
              <div>
                <label className="om-label om-label-dim" htmlFor="om-office">REPORTING OFFICE</label>
                <input id="om-office" className="om-field" value={office} onChange={(e) => setOffice(e.target.value)} />
              </div>
              <div>
                <label className="om-label om-label-dim" htmlFor="om-date">DATE OF REPORT</label>
                <input id="om-date" className="om-field" value={reportDate} onChange={(e) => setReportDate(e.target.value)} />
              </div>
            </div>

            <p className="om-muted om-top">
              The region&apos;s summary is drafted in the Intelligent Data Review tab and added to the matrix once a validator approves it.
            </p>

            <div className="om-two om-top">
              <div>
                <div className="om-label">VALIDATOR</div>
                <div className="om-field om-auto">{validator.full_name} (signed in)</div>
              </div>
              <div>
                <div className="om-label">DATE UPLOADED</div>
                <div className="om-field om-auto">Set automatically on save</div>
              </div>
            </div>

            <label className="om-label om-top" htmlFor="om-comment">VALIDATOR COMMENT</label>
            <textarea
              id="om-comment"
              className="om-textarea"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional. Required if the report is returned to the region."
            />

            <div className="om-label om-top">SAVE AS</div>
            <div className="om-radios" role="radiogroup" aria-label="Save as">
              {(["uploaded", "for_review", "returned"] as ReportStatus[]).map((s) => (
                <label key={s} className={saveAs === s ? "om-radio on" : "om-radio"}>
                  <input type="radio" name="om-save-as" checked={saveAs === s} onChange={() => setSaveAs(s)} />
                  {s === "uploaded" ? "Uploaded" : s === "for_review" ? "For review" : "Returned"}
                </label>
              ))}
            </div>

            {blocked && (
              <p className="om-blocked-hint" role="status">
                Saving is blocked.{" "}
                <button type="button" className="om-link" onClick={() => setShowBlocked(true)}>
                  See why
                </button>
              </p>
            )}

            <div className="om-actions om-end">
              <button type="button" className="om-btn-ghost" onClick={reset} disabled={step === 4}>
                BACK
              </button>
              <button type="button" className="om-btn-primary" onClick={handleSave}
                disabled={step === 4}
                aria-disabled={blocked}
                data-blocked={blocked ? "true" : undefined}
                title={blocked ? "Saving is blocked. Click to see why." : undefined}
              >
                {step === 4 ? "SAVING…" : "SAVE TO MATRIX"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showBlocked && failed.length > 0 && (
        <div
          className="om-overlay"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="om-blocked-title"
          onClick={() => setShowBlocked(false)}
        >
          <div className="om-popup om-popup-warn" onClick={(e) => e.stopPropagation()}>
            <div className="om-popup-x" aria-hidden="true">!</div>
            <h3 id="om-blocked-title">This report can&apos;t be saved yet</h3>
            <p className="om-popup-sub">
              {failed.length} automatic check{failed.length > 1 ? "s" : ""} failed. SAVE TO MATRIX stays off until {failed.length > 1 ? "they are" : "it is"} fixed.
            </p>

            <ul className="om-blocked-list">
              {failed.map((c) => (
                <li key={c.id}>
                  <span className="om-check-icon fail" aria-hidden="true">✕</span>
                  <span>
                    <b>{c.label}</b>
                    {c.detail && <em className="om-detail"> {c.detail}</em>}
                  </span>
                </li>
              ))}
            </ul>

            {dupFailed ? (
              <p className="om-blocked-help">
                This exact file is already in the Official Matrix. Choose a different file (for example, a revised
                version), or open the existing record in the Matrix tab.
              </p>
            ) : (
              <>
                <p className="om-blocked-help">
                  Go BACK and correct the region, report type, year or quarter. If you checked the document and your
                  selection is right, the reader may have misread it and you can save anyway.
                </p>
                <label className="om-override">
                  <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                  I checked the document myself and the selected region, type and period are correct.
                </label>
              </>
            )}

            <div className="om-popup-actions">
              <button
                type="button"
                className="om-btn-ghost"
                onClick={() => {
                  reset();
                }}
              >
                {dupFailed ? "CHOOSE ANOTHER FILE" : "BACK"}
              </button>
              {dupFailed ? (
                <button type="button" className="om-btn-primary" onClick={() => setShowBlocked(false)}>
                  OK
                </button>
              ) : (
                <button
                  type="button"
                  className="om-btn-primary"
                  disabled={!override}
                  onClick={() => {
                    setShowBlocked(false);
                    void handleSave();
                  }}
                >
                  SAVE ANYWAY
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
