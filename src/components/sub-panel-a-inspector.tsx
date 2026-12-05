import React, { useEffect, useRef, useState } from 'react';
import {
  scanPdfInBatches,
  preloadPdfEngine,
  REQUIRED_HEADINGS,
  ScanProgress,
  ScanResult,
} from '@/lib/batch-pdf-scanner';

export function SubPanelAInspector() {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isValidated, setIsValidated] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Holds the controller of the scan currently in flight
  const abortRef = useRef<AbortController | null>(null);

  // Load pdf.js and warm up OCR while the user is choosing a file
  useEffect(() => {
    preloadPdfEngine();
    return () => abortRef.current?.abort();
  }, []);

  // 1. Handle File Selection & Run RAM Pre-Inspection
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setFile(selectedFile);
    setIsValidated(false);
    setProgress(null);
    setIsScanning(true);

    try {
      const result: ScanResult = await scanPdfInBatches(selectedFile, {
        onProgress: (p) => {
          if (!ctrl.signal.aborted) setProgress(p);
        },
        signal: ctrl.signal,
      });

      if (ctrl.signal.aborted) return;

      // 2. Check if all required headings are present
      const hasAllHeadings = REQUIRED_HEADINGS.every((h) =>
        result.foundHeadings.includes(h)
      );
      setIsValidated(hasAllHeadings);
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return;
      console.error('Client scan failed:', err);
      setIsValidated(false);
    } finally {
      if (!ctrl.signal.aborted) setIsScanning(false);
    }
  };

  // 3. Send to FastAPI Backend (Runs OCR & RAG)
  const handleBackendUpload = async () => {
    if (!file || !isValidated) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch('http://localhost:8000/api/v1/process-report', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) throw new Error('Backend upload failed');
      const data = await response.json();

      console.log('FastAPI OCR & RAG indexing complete:', data);
      alert('Report successfully validated and submitted for AI processing!');
    } catch (err) {
      console.error('Backend submission error:', err);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="p-4 border rounded-lg bg-card text-card-foreground">
      <h3 className="font-bold text-lg">Sub-Panel A: Regional Draft Inspector</h3>
      <p className="text-sm text-muted-foreground mb-4">Client RAM Only Check</p>

      {/* File Input */}
      <input
        type="file"
        accept="application/pdf"
        onChange={handleFileChange}
        disabled={isScanning || isUploading}
        className="mb-4"
      />

      {/* Progress & Heading Indicators */}
      {isScanning && progress && (
        <div className="my-2">
          <p className="text-sm">Scanning: {progress.percentComplete}%</p>
          {progress.usingOcr && (
            <p className="text-xs text-muted-foreground">
              Scanned document detected, reading headers…
            </p>
          )}
          <div className="w-full bg-secondary h-2 rounded">
            <div
              className="bg-primary h-2 rounded transition-all"
              style={{ width: `${progress.percentComplete}%` }}
            />
          </div>
        </div>
      )}

      {/* Action Submit Button */}
      <button
        onClick={handleBackendUpload}
        disabled={!isValidated || isUploading || isScanning}
        className={`mt-4 px-4 py-2 rounded text-white font-medium ${
          isValidated && !isUploading
            ? 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
            : 'bg-gray-400 cursor-not-allowed opacity-60'
        }`}
      >
        {isUploading
          ? 'Uploading to FastAPI (OCR & RAG)...'
          : isValidated
          ? 'Submit Report to AI Pipeline'
          : 'Upload Locked (Headings Incomplete)'}
      </button>
    </div>
  );
}