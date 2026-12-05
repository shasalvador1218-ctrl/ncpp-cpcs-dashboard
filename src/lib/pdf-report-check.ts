import type { Worker } from "tesseract.js";
import englishLanguage from "@/assets/ocr-english.traineddata.gz.asset.json";
import { formatPdfTextItems, needsPageOcr } from "./pdf-report-reader";

export type PdfInspection = {
  /** Cleaned text of Page 1 for header & region validation. */
  firstPageText: string;
  totalPages: number;
  dulySigned: boolean;
};

export type PdfInspectOptions = {
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
};

const MAX_OCR_RENDER_SCALE = 2;
const MAX_OCR_CANVAS_SIDE = 2000;
const SIGNATURE_LABEL = /signature|signed|prepared|reviewed|certified|approved|noted/i;

type OcrWord = { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } };

/**
 * Sanitizes extracted header text before passing it to downstream checkers.
 * Replaces non-regional domain acronyms (e.g., Children-At-Risk) so that 
 * downstream region detectors do not mistake them for Cordillera Administrative Region (CAR).
 */
function sanitizeHeaderText(text: string): string {
  if (!text) return "";
  return text
    // Replace explicit "children-at-risk (CAR)" or variations
    .replace(/\bchildren[- ]at[- ]risk\s*\(\s*CAR\s*\)/gi, "children-at-risk (CHILDREN_AT_RISK)")
    // Replace standalone CAR when in child protection / WCPD context
    .replace(/\bCAR\b(?=\s*[\)-]|\s+beneficiar|\s+children|\s+youth|\s+pupil|\s+student)/gi, "CHILDREN_AT_RISK")
    // Normalize "CAM NORTE" to prevent triggering false CAR matches
    .replace(/\bCAM\s+NORTE\b/gi, "CAMARINES NORTE");
}

// Works with tesseract.js v5 (data.words) and v6 (data.blocks -> ... -> words).
function collectWords(data: any): OcrWord[] {
  if (Array.isArray(data.words)) return data.words;
  const words: OcrWord[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) words.push(...(l.words ?? []));
  return words;
}

// OCR cannot read a handwritten signature, so look for ink in the band just below a signature label.
function hasInkNearLabel(canvas: HTMLCanvasElement, words: OcrWord[]): boolean {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  for (const w of words.filter(w => SIGNATURE_LABEL.test(w.text))) {
    const { x0, x1, y1 } = w.bbox;
    const sx = Math.max(0, Math.round(x0 - canvas.width * 0.05));
    const sw = Math.min(canvas.width - sx, Math.round(x1 - x0 + canvas.width * 0.3));
    const sy = Math.min(canvas.height - 1, y1 + 2);
    const sh = Math.min(canvas.height - sy, Math.round(canvas.height * 0.03));
    if (sw <= 0 || sh <= 0) continue;
    const { data } = ctx.getImageData(sx, sy, sw, sh);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 110 && data[i + 1] < 110 && data[i + 2] < 110) dark++;
    if (dark / (sw * sh) > 0.01) return true;
  }
  return false;
}

export async function inspectPdf(buffer: ArrayBuffer, options: PdfInspectOptions = {}): Promise<PdfInspection> {
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  let ocr: Worker | undefined;
  const abort = () => { void task.destroy(); if (ocr) void ocr.terminate(); };
  signal?.addEventListener("abort", abort, { once: true });

  try {
    const pdf = await task.promise;
    const totalPages = pdf.numPages;

    const getOcr = async () => {
      if (ocr) return ocr;
      const { createWorker, OEM } = await import("tesseract.js");
      signal?.throwIfAborted();
      ocr = await createWorker("eng", OEM.LSTM_ONLY, {
        workerPath: new URL("/ocr/worker.min.js", window.location.origin).href,
        corePath: new URL("/ocr/tesseract-core-lstm.wasm.js", window.location.origin).href,
        langPath: new URL(".", new URL(englishLanguage.url, window.location.origin)).href,
        workerBlobURL: false,
        cacheMethod: "none",
      });
      signal?.throwIfAborted();
      return ocr;
    };

    const ocrPage = async <T,>(number: number, inspect: (text: string, words: OcrWord[], canvas: HTMLCanvasElement) => T) => {
      const page = await pdf.getPage(number);
      let canvas: HTMLCanvasElement | undefined;
      try {
        const worker = await getOcr();
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(MAX_OCR_RENDER_SCALE, MAX_OCR_CANVAS_SIDE / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvas, viewport }).promise;
        signal?.throwIfAborted();
        const result = await (worker as any).recognize(canvas, {}, { blocks: true, text: true });
        signal?.throwIfAborted();
        return inspect(result.data.text ?? "", collectWords(result.data), canvas);
      } finally {
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        page.cleanup();
      }
    };

    // 1. Read Page 1 only for the letterhead / indorsement Region name
    onProgress?.("Reading page 1 letterhead to check the Region name…");
    const firstPage = await pdf.getPage(1);
    let page1RawText = "";
    try {
      const content = await firstPage.getTextContent();
      page1RawText = formatPdfTextItems(content.items.flatMap(item => "str" in item ? [item] : []));
    } finally {
      firstPage.cleanup();
    }

    if (needsPageOcr(page1RawText)) {
      onProgress?.("Page 1 is scanned. Reading page 1 with OCR…");
      page1RawText += "\n" + await ocrPage(1, text => text);
    }

    // Apply sanitization to ensure "children-at-risk (CAR)" or "CAM NORTE" never trigger regional CAR matches
    const firstPageText = sanitizeHeaderText(page1RawText.trim());

    // 2. Last page: signature check of the personnel
    onProgress?.(`Checking the last page (page ${totalPages}) for the signature…`);
    const dulySigned = await ocrPage(totalPages, (text, words, canvas) =>
      SIGNATURE_LABEL.test(text) && hasInkNearLabel(canvas, words));

    return { firstPageText, totalPages, dulySigned };
  } finally {
    signal?.removeEventListener("abort", abort);
    if (ocr) await ocr.terminate();
    await task.destroy();
  }
}