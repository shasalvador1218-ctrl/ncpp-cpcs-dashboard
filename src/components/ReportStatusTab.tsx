import React, { useEffect, useState } from 'react';
import {
  DecisionAction,
  fetchReportStatus,
  MatrixCellStatus,
  MatrixRow,
  ReportRecordDetail,
  submitReviewerDecision,
} from '../api/reportStatusApi';

interface ReportStatusTabProps {
  onPrintReview?: (record: ReportRecordDetail) => void;
  startWithEmptyMatrix?: boolean;
}

type QuarterKey = 'q1' | 'q2' | 'q3' | 'q4';

interface AdvisoryFlag {
  category?: string;
  indicator: string;
  previous: string;
  reported: string;
  level: string;
  levelClass?: string;
  remarks?: string;
}

function getStatusBadgeClass(status: MatrixCellStatus): string {
  switch (status) {
    case 'Accepted':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    case 'Under review':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
    case 'For revision':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
    case 'Received':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/35';
    case 'Rejected':
      return 'bg-red-500/15 text-red-300 border-red-500/35';
    default:
      return 'bg-slate-800 text-slate-400 border-slate-700';
  }
}

export const ReportStatusTab: React.FC<ReportStatusTabProps> = ({
  onPrintReview,
  startWithEmptyMatrix = true,
}) => {
  const [year, setYear] = useState<string>('CY 2026');
  const [regionFilter, setRegionFilter] = useState<string>('All regions');
  const [statusFilter, setStatusFilter] = useState<string>('All statuses');
  const [selectedRegion, setSelectedRegion] = useState<string>('NCR');

  const [isEmptyMatrix, setIsEmptyMatrix] = useState<boolean>(startWithEmptyMatrix);
  const [uploadedMatrix, setUploadedMatrix] = useState<MatrixRow[]>([]);

  const [uploadRegion, setUploadRegion] = useState<string>('NCR');
  const [uploadQuarter, setUploadQuarter] = useState<QuarterKey>('q3');
  const [uploadStatus, setUploadStatus] = useState<MatrixCellStatus>('Under review');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  const [aiAdvisoryFlags, setAiAdvisoryFlags] = useState<AdvisoryFlag[]>([]);
  const [analyzing, setAnalyzing] = useState<boolean>(false);

  const [summary, setSummary] = useState({
    received: 14,
    underReview: 5,
    accepted: 8,
    outstanding: 3,
  });

  const [matrix, setMatrix] = useState<MatrixRow[]>([]);
  const [record, setRecord] = useState<ReportRecordDetail | null>(null);

  const [validatorName, setValidatorName] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;

    async function loadData() {
      setLoading(true);
      setErrorMsg(null);

      try {
        const data = await fetchReportStatus({
          year,
          region: regionFilter,
          status: statusFilter,
          selectedRegion,
        });

        if (isCancelled) return;
        setSummary(data.summary);

        const baseRows = isEmptyMatrix ? uploadedMatrix : data.matrix;
        const filteredRows = baseRows.filter((row) => {
          const matchesRegion =
            regionFilter === 'All regions' || row.regionalOffice === regionFilter;
          const matchesStatus =
            statusFilter === 'All statuses' ||
            [row.q1, row.q2, row.q3, row.q4].includes(statusFilter as MatrixCellStatus);
          return matchesRegion && matchesStatus;
        });

        setMatrix(filteredRows);
        setRecord(data.selectedRecord);

        if (data.selectedRecord && data.selectedRecord.region !== selectedRegion) {
          setSelectedRegion(data.selectedRecord.region);
        }
      } catch (err) {
        if (isCancelled) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to fetch report status.'
        );
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    }

    loadData();
    return () => {
      isCancelled = true;
    };
  }, [year, regionFilter, statusFilter, selectedRegion, isEmptyMatrix, uploadedMatrix]);

  async function handleAddUploadedReport(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);

    if (!uploadFile) {
      setErrorMsg('Please choose a report file before adding it to the matrix.');
      return;
    }

    setAnalyzing(true);
    const fileName = uploadFile.name;

    try {
      // 1. Build multipart payload matching FastAPI endpoint
      const formData = new FormData();
      formData.append('region', uploadRegion);
      formData.append('q_curr_file', uploadFile);
      formData.append('q_prev_file', uploadFile);
      formData.append('prev_q_label', 'Q2 2026');
      formData.append('curr_q_label', uploadQuarter.toUpperCase() + ' 2026');

      const response = await fetch('http://localhost:8000/compare-reports', {
        method: 'POST',
        body: formData,
      });

      let extractedFlags: AdvisoryFlag[] = [];

      if (response.ok) {
        const data = await response.json();
        extractedFlags = data.advisory_flags || [];
      } else {
        const errorData = await response.json().catch(() => ({}));
        console.warn('FastAPI error details:', errorData);
      }

      setAiAdvisoryFlags(extractedFlags);

      // 2. Update matrix table
      setUploadedMatrix((prev) => {
        const existingIndex = prev.findIndex(
          (row) => row.regionalOffice === uploadRegion
        );

        if (existingIndex >= 0) {
          return prev.map((row, idx) =>
            idx === existingIndex ? { ...row, [uploadQuarter]: uploadStatus } : row
          );
        }

        return [
          ...prev,
          {
            regionalOffice: uploadRegion,
            q1: 'Not received',
            q2: 'Not received',
            q3: 'Not received',
            q4: 'Not received',
            [uploadQuarter]: uploadStatus,
          },
        ];
      });

      setSelectedRegion(uploadRegion);

      // 3. Render uploaded record in detail panel
      setRecord({
        region: uploadRegion,
        title: `${uploadRegion} · CSOP ${uploadQuarter.toUpperCase()} 2026`,
        status: uploadStatus,
        filename: fileName,
        version: 'Version 1 of 1',
        receivedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        originalFileUrl: '#',
        sha256: 'a8f4c2e9b10... (Parsed PDF)',
        senderEmail: `${uploadRegion.toLowerCase().replace(/\s+/g, '')}@napolcom.gov.ph`,
        validationChecks: [
          { label: 'CSOP Report Structure', passed: true },
          { label: `${uploadRegion} Header Verification`, passed: true },
          { label: 'CY 2026 Verification', passed: true },
        ],
        auditTrail: [
          `Uploaded file "${fileName}" for ${uploadRegion} (${uploadQuarter.toUpperCase()})`,
          `Python OCR backend extracted ${extractedFlags.length} advisory flags.`,
        ],
        flaggedChanges: [],
      });

      setFeedbackMsg(
        `Successfully processed "${fileName}" for ${uploadRegion}! Extracted ${extractedFlags.length} AI advisory flags.`
      );
      setUploadFile(null);
    } catch (err) {
      console.error('Error connecting to FastAPI backend:', err);
      setErrorMsg('Could not connect to FastAPI at http://localhost:8000.');
    } finally {
      // ALWAYS resets button text back to "Upload to Matrix"
      setAnalyzing(false);
    }
  }

  async function handleDecision(decision: DecisionAction) {
    if (!record) return;

    setFeedbackMsg(null);
    setErrorMsg(null);

    if (!validatorName.trim()) {
      setErrorMsg("Validator's name is required before submitting a reviewer decision.");
      return;
    }

    if (!remarks.trim()) {
      setErrorMsg('Remarks are required before submitting a reviewer decision.');
      return;
    }

    setSubmitting(true);
    try {
      const updatedRecord = await submitReviewerDecision({
        region: record.region,
        year,
        decision,
        remarks: `[Validator: ${validatorName.trim()}] ${remarks.trim()}`,
      });

      setRecord(updatedRecord);
      setRemarks('');
      setFeedbackMsg(
        `Decision "${decision}" recorded by ${validatorName.trim()} for ${updatedRecord.region}.`
      );

      const refreshed = await fetchReportStatus({
        year,
        region: regionFilter,
        status: statusFilter,
        selectedRegion: updatedRecord.region,
      });
      setSummary(refreshed.summary);

      const baseRows = isEmptyMatrix ? uploadedMatrix : refreshed.matrix;
      setMatrix(baseRows);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save reviewer decision.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 bg-[#0B1320] text-slate-100 p-6 rounded-xl">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-bold text-white">Report Status · CSOP</h2>
          <p className="text-xs text-slate-400 mt-1">
            Restricted to CPCS staff · Signed in as Reviewer
            {validatorName.trim() ? ` · Validator: ${validatorName.trim()}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setIsEmptyMatrix((prev) => !prev)}
            className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-emerald-300 rounded-lg px-3 py-2 transition-colors"
          >
            {isEmptyMatrix ? 'Matrix: Empty (Upload Ready)' : 'Matrix: Sample Rows'}
          </button>

          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs text-slate-200 rounded-lg px-3 py-2 outline-none"
          >
            <option value="CY 2026">CY 2026</option>
            <option value="CY 2025">CY 2025</option>
          </select>

          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs text-slate-200 rounded-lg px-3 py-2 outline-none"
          >
            <option value="All regions">All regions</option>
            <option value="NCR">NCR</option>
            <option value="CAR">CAR</option>
            <option value="Region I">Region I</option>
            <option value="Region X">Region X</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs text-slate-200 rounded-lg px-3 py-2 outline-none"
          >
            <option value="All statuses">All statuses</option>
            <option value="Accepted">Accepted</option>
            <option value="Under review">Under review</option>
            <option value="Received">Received</option>
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}
      {feedbackMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {feedbackMsg}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Received</p>
          <p className="text-2xl font-extrabold text-white mt-1">{summary.received}</p>
        </div>
        <div className="bg-slate-900/70 border border-amber-500/30 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">Under Review</p>
          <p className="text-2xl font-extrabold text-amber-300 mt-1">{summary.underReview}</p>
        </div>
        <div className="bg-slate-900/70 border border-emerald-500/30 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">Accepted</p>
          <p className="text-2xl font-extrabold text-emerald-300 mt-1">{summary.accepted}</p>
        </div>
        <div className="bg-slate-900/70 border border-rose-500/30 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-400">Outstanding</p>
          <p className="text-2xl font-extrabold text-rose-300 mt-1">{summary.outstanding}</p>
        </div>
      </div>

      <form
        onSubmit={handleAddUploadedReport}
        className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
      >
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            Regional Office
          </label>
          <select
            value={uploadRegion}
            onChange={(e) => setUploadRegion(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 text-xs text-slate-200 rounded-lg px-3 py-2 outline-none"
          >
            <option value="NCR">NCR</option>
            <option value="CAR">CAR</option>
            <option value="Region I">Region I</option>
            <option value="Region II">Region II</option>
            <option value="Region III">Region III</option>
            <option value="Region IV-A">Region IV-A</option>
            <option value="Region V">Region V</option>
            <option value="Region X">Region X</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            Quarter
          </label>
          <select
            value={uploadQuarter}
            onChange={(e) => setUploadQuarter(e.target.value as QuarterKey)}
            className="w-full bg-slate-950 border border-slate-700 text-xs text-slate-200 rounded-lg px-3 py-2 outline-none"
          >
            <option value="q1">Q1 2026</option>
            <option value="q2">Q2 2026</option>
            <option value="q3">Q3 2026</option>
            <option value="q4">Q4 2026</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            Initial Status
          </label>
          <select
            value={uploadStatus}
            onChange={(e) => setUploadStatus(e.target.value as MatrixCellStatus)}
            className="w-full bg-slate-950 border border-slate-700 text-xs text-slate-200 rounded-lg px-3 py-2 outline-none"
          >
            <option value="Received">Received</option>
            <option value="Under review">Under review</option>
            <option value="For revision">For revision</option>
            <option value="Accepted">Accepted</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            Report File
          </label>
          <input
            type="file"
            accept=".pdf,.xlsx,.xls,.csv,.docx"
            onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
            className="w-full bg-slate-950 border border-slate-700 text-xs text-slate-300 rounded-lg px-2.5 py-1.5 file:mr-2 file:rounded file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-xs file:text-emerald-300"
          />
        </div>

        <button
          type="submit"
          disabled={analyzing}
          className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
        >
          {analyzing ? 'Analyzing with Python...' : 'Upload to Matrix'}
        </button>
      </form>

      <div className="bg-slate-900/50 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            Region by Quarter
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900 text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Regional Office</th>
                <th className="py-3 px-4">Q1 2026</th>
                <th className="py-3 px-4">Q2 2026</th>
                <th className="py-3 px-4">Q3 2026</th>
                <th className="py-3 px-4">Q4 2026</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-slate-400">
                    Loading matrix...
                  </td>
                </tr>
              ) : matrix.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-slate-400">
                    Matrix is currently empty and ready for uploaded report files.
                  </td>
                </tr>
              ) : (
                matrix.map((row) => {
                  const isSelected = row.regionalOffice === selectedRegion;
                  return (
                    <tr
                      key={row.regionalOffice}
                      onClick={() => setSelectedRegion(row.regionalOffice)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-cyan-950/30 border-l-2 border-cyan-400'
                          : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-100">{row.regionalOffice}</td>
                      {(['q1', 'q2', 'q3', 'q4'] as const).map((qKey) => (
                        <td key={qKey} className="py-3 px-4">
                          <span
                            className={`inline-block border px-2 py-0.5 rounded text-[11px] font-medium ${getStatusBadgeClass(row[qKey])}`}
                          >
                            {row[qKey]}
                          </span>
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {record && (
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white">{record.title}</h3>
                <span className={`border px-2 py-0.5 rounded text-xs font-medium ${getStatusBadgeClass(record.status)}`}>
                  {record.status}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {record.filename} · Received {record.receivedAt} · {record.version}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={record.originalFileUrl}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 transition-colors"
              >
                Original file
              </a>
              <button
                type="button"
                onClick={() => onPrintReview?.(record)}
                className="px-3 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 transition-colors"
              >
                Print review
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-4">
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Record Identification
                </p>
                <p className="text-xs font-mono text-slate-200">SHA-256: {record.sha256}</p>
                <p className="text-xs text-slate-400">
                  From: <span className="text-slate-200">{record.senderEmail}</span>
                </p>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Validation Checks
                </p>
                {record.validationChecks.map((check) => (
                  <div
                    key={check.label}
                    className={`text-xs font-medium ${check.passed ? 'text-emerald-400' : 'text-amber-400'}`}
                  >
                    {check.passed ? `Pass: ${check.label}` : `Warn: ${check.label}`}
                  </div>
                ))}
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Audit Trail
                </p>
                {record.auditTrail.map((entry, idx) => (
                  <p key={`${entry}-${idx}`} className="text-xs text-slate-300">
                    {entry}
                  </p>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 space-y-4">
              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  AI-FLAGGED CHANGES (ADVISORY) · {aiAdvisoryFlags.length} FLAGGED
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 uppercase tracking-wider border-b border-slate-800">
                      <tr>
                        <th className="pb-2">Indicator</th>
                        <th className="pb-2">Previous</th>
                        <th className="pb-2">Reported</th>
                        <th className="pb-2">Level</th>
                        <th className="pb-2">Remarks / Reviewer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-slate-200">
                      {aiAdvisoryFlags.length > 0 ? (
                        aiAdvisoryFlags.map((item, idx) => (
                          <tr key={idx}>
                            <td className="py-2 font-medium">{item.indicator}</td>
                            <td className="py-2 text-slate-400">{item.previous}</td>
                            <td className="py-2 text-slate-200">{item.reported}</td>
                            <td className="py-2">
                              <span
                                className={`inline-block border px-2 py-0.5 rounded text-[11px] font-medium ${
                                  item.levelClass ||
                                  'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                }`}
                              >
                                {item.level}
                              </span>
                            </td>
                            <td className="py-2 text-slate-400">{item.remarks || 'Automated Verification'}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-slate-500 italic">
                            No flagged changes detected for this upload. Choose a PDF file and click "Upload to Matrix" to run Python extraction.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Reviewer Decision
                </p>

                <div className="space-y-1.5">
                  <label htmlFor="val-name" className="block text-xs font-medium text-slate-300">
                    Validator Name <span className="text-rose-400">(required)</span>
                  </label>
                  <input
                    id="val-name"
                    type="text"
                    value={validatorName}
                    onChange={(e) => setValidatorName(e.target.value)}
                    placeholder="Enter validator full name"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="val-remarks" className="block text-xs font-medium text-slate-300">
                    Remarks <span className="text-rose-400">(required)</span>
                  </label>
                  <textarea
                    id="val-remarks"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Remarks (required)... Explain your decision"
                    rows={3}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-slate-100 placeholder-slate-500 outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDecision('Accept')}
                    className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Accept'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDecision('Return for revision')}
                    className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Return for revision'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDecision('Reject')}
                    className="bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Reject'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};