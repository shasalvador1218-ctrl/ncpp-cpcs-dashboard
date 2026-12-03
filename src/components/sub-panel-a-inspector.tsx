import React, { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, ShieldCheck, AlertTriangle } from 'lucide-react';
import { cn } from "@/lib/utils";
import { scanPdfInBatches, preloadPdfEngine } from "@/lib/batch-pdf-scanner";
import type { ScanProgress } from "@/lib/batch-pdf-scanner";

export function SubPanelAInspector() {
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [result, setResult] = useState<{ totalPages: number; foundHeadings: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Warm up pdfjs in the background so the first scan starts faster.
  useEffect(() => {
    preloadPdfEngine().catch(() => {});
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanning(true);
    setProgress(null);
    setResult(null);
    setError(null);

    try {
      const scanData = await scanPdfInBatches(file, {
        onProgress: (p: ScanProgress) => setProgress(p),
      });

      setResult({
        totalPages: scanData.totalPages,
        foundHeadings: scanData.foundHeadings,
      });
    } catch (err) {
      console.error('PDF batch scanning failed:', err);
      setError('Failed to scan the PDF. Please check the file and try again.');
    } finally {
      setIsScanning(false);
    }
  };

  const isComplete = !!result && result.foundHeadings.length >= 4;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-slate-100 max-w-2xl mx-auto space-y-5 shadow-xl font-sans">
      {/* Header Banner */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-slate-100">
              Sub-Panel A: Regional Draft Inspector
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Client RAM Only
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Scans pages 1–3 immediately, then batch processes remaining pages in 5-page chunks.
          </p>
        </div>
      </div>

      {/* File Input */}
      <input
        type="file"
        accept=".pdf"
        onChange={handleFileChange}
        disabled={isScanning}
        className="block w-full text-xs text-slate-400 file:mr-4 file:py-2.5 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-500 cursor-pointer disabled:opacity-50"
      />

      {/* Live Batch Progress Bar */}
      {isScanning && progress && (
        <div className="bg-slate-950 p-4 rounded-lg border border-slate-800 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
              {progress.phase === 'PHASE_1_INITIAL'
                ? 'Phase 1: Scanning Initial 3 Header Pages...'
                : `Phase 2: Processing 5-Page Batch ${progress.currentBatch} of ${progress.totalBatches}`}
            </span>
            <span className="font-mono text-blue-400 font-semibold">
              {progress.percentComplete}%
            </span>
          </div>

          <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden">
            <div
              className="bg-blue-500 h-full transition-all duration-200 ease-out"
              style={{ width: `${progress.percentComplete}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 pt-1">
            <span>
              Pages Parsed: {progress.processedPages} / {progress.totalPages}
            </span>
            <span>Headings Found: {progress.detectedHeadings.length}/5</span>
          </div>
        </div>
      )}

      {/* Error Message */}
      {error && !isScanning && (
        <div className="p-4 rounded-lg border bg-red-950/20 border-red-500/30 text-red-300 text-xs">
          {error}
        </div>
      )}

      {/* Completion Summary Card */}
      {result && !isScanning && (
        <div
          className={cn(
            "p-4 rounded-lg border flex items-start gap-3 text-xs",
            isComplete
              ? "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
              : "bg-amber-950/20 border-amber-500/30 text-amber-300"
          )}
        >
          {isComplete ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" />
          )}
          <div className="space-y-1">
            <p className="font-semibold text-sm">
              Batch Scan Complete ({result.totalPages} Total Pages Parsed)
            </p>
            <p className="opacity-90">
              Successfully inspected initial 3 pages + remaining pages in 5-page chunks. Detected{' '}
              {result.foundHeadings.length} of 5 required structural headings across all batches.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// Default export as well, so both import styles work
export default SubPanelAInspector;