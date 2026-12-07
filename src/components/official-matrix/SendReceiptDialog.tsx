import { useEffect, useState } from "react";
import {
  previewReceipt,
  regionName,
  sendReceipt,
  type OfficialReport,
  type ReceiptPreview,
} from "../../lib/officialMatrixApi";

interface Props {
  report: OfficialReport;
  /** Closes the popup. `sent` is true only after the email went out. */
  onClose: (sent: boolean) => void;
}

export default function SendReceiptDialog({ report, onClose }: Props) {
  const [preview, setPreview] = useState<ReceiptPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    previewReceipt(report.id)
      .then((p) => {
        if (active) setPreview(p);
      })
      .catch((e: unknown) => {
        if (active) setLoadError(e instanceof Error ? e.message : "Could not load the message.");
      });
    return () => {
      active = false;
    };
  }, [report.id]);

  async function handleSend() {
    setSending(true);
    setSendError(null);
    try {
      await sendReceipt(report.id);
      onClose(true);
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "Sending failed.");
      setSending(false);
    }
  }

  return (
    <div className="om-overlay" role="dialog" aria-modal="true" aria-label="Send auto-reply to the region">
      <div className="om-popup">
        <div className="om-popup-check" aria-hidden="true">✓</div>
        <h3>Report verified and uploaded</h3>
        <p className="om-popup-sub">
          {regionName(report.region_code)} · {report.report_type} · {report.year} {report.quarter} is now in the
          Official Matrix.
        </p>

        <div className="om-label">AUTO-REPLY TO THE REGION (PREVIEW)</div>

        {loadError && <p className="om-error" role="alert">{loadError}</p>}
        {!preview && !loadError && <p className="om-muted">Loading message…</p>}

        {preview && (
          <div className="om-mail">
            <div className="om-mail-head">
              <span>To</span>
              <b>{preview.to}</b>
              <span>Subject</span>
              <b>{preview.subject}</b>
            </div>
            <div className="om-mail-body">{preview.text}</div>
          </div>
        )}

        {preview && (
          <p className="om-muted">
            Will be sent to the region&apos;s registered contact email. The report is already saved as Uploaded.
          </p>
        )}
        {sendError && <p className="om-error" role="alert">{sendError}</p>}

        <div className="om-popup-actions">
          <button type="button" className="om-btn-ghost" onClick={() => onClose(false)} disabled={sending}>
            SEND LATER
          </button>
          <button
            type="button"
            className="om-btn-primary"
            onClick={handleSend}
            disabled={!preview || sending}
          >
            {sending ? "SENDING…" : "SEND TO REGION"}
          </button>
        </div>
      </div>
    </div>
  );
}
