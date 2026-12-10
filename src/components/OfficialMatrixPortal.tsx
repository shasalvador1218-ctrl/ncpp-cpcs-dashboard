import { useCallback, useEffect, useState } from "react";
import "./OfficialMatrix.css";
import {
  currentQuarter,
  listReports,
  type OfficialReport,
  type Quarter,
  type Validator,
} from "../lib/officialMatrixApi";
import MatrixTab from "./official-matrix/MatrixTab";
import SendReceiptDialog from "./official-matrix/SendReceiptDialog";
import UploadTab from "./official-matrix/UploadTab";

interface Props {
  /** Provided by OfficialMatrixGate once the signed-in email is verified. */
  validator: Validator;
}

type Tab = "matrix" | "upload";

export default function OfficialMatrixPortal({ validator }: Props) {
  const [tab, setTab] = useState<Tab>("matrix");
  const [year, setYear] = useState(new Date().getFullYear());
  const [quarter, setQuarter] = useState<Quarter>(currentQuarter());
  const [reports, setReports] = useState<OfficialReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [receiptFor, setReceiptFor] = useState<OfficialReport | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReports(await listReports(year, quarter));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load reports.");
    } finally {
      setLoading(false);
    }
  }, [year, quarter]);

  useEffect(() => {
    void load();
  }, [load]);

  function openReceipt(report: OfficialReport) {
    setReceiptFor(report);
  }

  async function handleSaved(saved: OfficialReport) {
    // Show the saved period in the matrix, then offer the auto-reply.
    // Put the saved row in the list right away, so it shows even before the reload finishes.
    setReports((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
    setYear(saved.year);
    setQuarter(saved.quarter);
    setTab("matrix");
    setNotice(null);
    if (saved.year === year && saved.quarter === quarter) await load();
    if (saved.status === "uploaded") setReceiptFor(saved);
    else setNotice("Saved. No email is sent unless the report is marked as Uploaded.");
  }

  async function handleReceiptClosed(sent: boolean) {
    setReceiptFor(null);
    setNotice(sent ? "Auto-reply sent to the region's registered email." : null);
    await load();
  }

  return (
    <div className="om">
      <div className="om-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "matrix"} className={tab === "matrix" ? "om-tab on" : "om-tab"} onClick={() => setTab("matrix")}>
          Matrix
        </button>
        <button type="button" role="tab" aria-selected={tab === "upload"} className={tab === "upload" ? "om-tab on" : "om-tab"} onClick={() => setTab("upload")}>
          Upload
        </button>
      </div>

      {notice && <p className="om-notice" role="status">{notice}</p>}

      {tab === "matrix" ? (
        <MatrixTab
          validator={validator}
          reports={reports}
          loading={loading}
          error={error}
          year={year}
          quarter={quarter}
          onPeriodChange={(y, q) => {
            setYear(y);
            setQuarter(q);
          }}
          onChanged={() => void load()}
          onOpenReceipt={openReceipt}
        />
      ) : (
        <UploadTab
          validator={validator}
          defaultYear={year}
          defaultQuarter={quarter}
          onSaved={(r) => void handleSaved(r)}
        />
      )}

      {receiptFor && <SendReceiptDialog report={receiptFor} onClose={(sent) => void handleReceiptClosed(sent)} />}
    </div>
  );
}
