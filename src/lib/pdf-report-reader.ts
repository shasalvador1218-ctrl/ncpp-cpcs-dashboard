import type { Worker } from "tesseract.js";

export type KeyPagesScanResult = {
  text: string;
  pagesRead: number;
  totalPages: number;
};

export type ReportReadOptions = {
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  onKeyPages?: (result: KeyPagesScanResult) => void;
  /** Only pages 1..maxOcrPages are OCR'd when scanned; later pages keep their text layer only. Default: all pages. */
  maxOcrPages?: number;
};

const PRIORITY_PAGE_COUNT = 3;
const MAX_OCR_RENDER_SCALE = 2;
const MAX_OCR_CANVAS_SIDE = 2000;

// Assess each page so a text layer elsewhere cannot hide a scanned page.
export function needsPageOcr(text: string): boolean {
  return text.replace(/[^\p{L}\p{N}]/gu, "").length < 80;
}

type PdfTextItem = { str: string; transform?: number[]; width?: number; height?: number; hasEOL?: boolean };

// Preserve row breaks and wide column gaps so validation can isolate table cells.
export function formatPdfTextItems(items: PdfTextItem[]): string {
  const lines: string[] = [];
  let line = "";
  let previous: PdfTextItem | undefined;
  const finishLine = () => { if (line.trim()) lines.push(line.trim()); line = ""; };
  for (const item of items) {
    const y = item.transform?.[5];
    const previousY = previous?.transform?.[5];
    if (line && (previous?.hasEOL || (y !== undefined && previousY !== undefined && Math.abs(y - previousY) > 2))) finishLine();
    if (line && item.str) {
      const x = item.transform?.[4];
      const previousX = previous?.transform?.[4];
      const previousEnd = previousX !== undefined ? previousX + (previous?.width ?? 0) : undefined;
      const gap = x !== undefined && previousEnd !== undefined ? x - previousEnd : 0;
      line += gap > Math.max(8, (item.height ?? 10) * 0.75) ? "  " : " ";
    }
    line += item.str;
    if (item.hasEOL) finishLine();
    previous = item;
  }
  finishLine();
  return lines.join("\n");
}

export async function extractPdfText(buffer: ArrayBuffer, options: ReportReadOptions = {}): Promise<string> {
  const { signal, onProgress, onKeyPages, maxOcrPages = Number.POSITIVE_INFINITY } = options;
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
    const pages: string[] = [];
    const readPage = async (number: number, keyPage: boolean) => {
      signal?.throwIfAborted();
      const page = await pdf.getPage(number);
      let canvas: HTMLCanvasElement | undefined;
      try {
        const content = await page.getTextContent();
        const text = formatPdfTextItems(content.items.flatMap(item => "str" in item ? [item] : []));
        pages.push(text);
        if (needsPageOcr(text) && number <= maxOcrPages) {
          onProgress?.(`Reading scanned ${keyPage ? "key " : ""}page ${number} of ${pdf.numPages} with OCR…`);
          if (!ocr) {
            const { createWorker, OEM } = await import("tesseract.js");
            signal?.throwIfAborted();
            ocr = await createWorker("eng", OEM.LSTM_ONLY, {
              workerPath: new URL("/ocr/worker.min.js", window.location.origin).href,
              corePath: new URL("/ocr/tesseract-core-lstm.wasm.js", window.location.origin).href,
              // Self-hosted in public/ocr so OCR works on any host, not only Lovable.
              langPath: new URL("/ocr/", window.location.origin).href,
              workerBlobURL: false,
              cacheMethod: "none",
            });
            signal?.throwIfAborted();
          }
          const base = page.getViewport({ scale: 1 });
          // Reuse one worker and release each moderately sized canvas before the next page.
          const scale = Math.min(MAX_OCR_RENDER_SCALE, MAX_OCR_CANVAS_SIDE / Math.max(base.width, base.height));
          const viewport = page.getViewport({ scale });
          canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          signal?.throwIfAborted();
          const recognized = await ocr.recognize(canvas);
          signal?.throwIfAborted();
          pages.push(recognized.data.text);
        }
      } finally {
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        page.cleanup();
      }
    };

    const priorityEnd = Math.min(PRIORITY_PAGE_COUNT, pdf.numPages);
    onProgress?.(`Checking key pages (1–${priorityEnd} of ${pdf.numPages})…`);
    for (let number = 1; number <= priorityEnd; number++) {
      onProgress?.(`Checking key page ${number} of ${priorityEnd}…`);
      await readPage(number, true);
    }
    signal?.throwIfAborted();
    onKeyPages?.({ text: pages.join("\n"), pagesRead: priorityEnd, totalPages: pdf.numPages });

    if (priorityEnd < pdf.numPages) {
      onProgress?.(`Key pages checked (1–${priorityEnd} of ${pdf.numPages}). Scanning remaining pages…`);
      for (let number = priorityEnd + 1; number <= pdf.numPages; number++) {
        signal?.throwIfAborted();
        onProgress?.(`Scanning remaining pages (page ${number} of ${pdf.numPages})…`);
        await readPage(number, false);
      }
    }
    return pages.join("\n");
  } finally {
    signal?.removeEventListener("abort", abort);
    if (ocr) await ocr.terminate();
    await task.destroy();
  }
}