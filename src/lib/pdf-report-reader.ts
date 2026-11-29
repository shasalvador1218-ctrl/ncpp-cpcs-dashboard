import type { Worker } from "tesseract.js";
import englishLanguage from "@/assets/ocr-english.traineddata.gz.asset.json";

export type ReportReadOptions = {
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
};

// Assess each page so a text layer elsewhere cannot hide a scanned page.
export function needsPageOcr(text: string): boolean {
  return text.replace(/[^\p{L}\p{N}]/gu, "").length < 80;
}

export async function extractPdfText(buffer: ArrayBuffer, options: ReportReadOptions = {}): Promise<string> {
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
    const pages: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      signal?.throwIfAborted();
      onProgress?.(`Reading PDF page ${number} of ${pdf.numPages}…`);
      const page = await pdf.getPage(number);
      let canvas: HTMLCanvasElement | undefined;
      try {
        const content = await page.getTextContent();
        const text = content.items.map(item => "str" in item ? item.str : "").join(" ");
        pages.push(text);
        if (needsPageOcr(text)) {
          onProgress?.(`Reading scanned page ${number} of ${pdf.numPages} with OCR…`);
          if (!ocr) {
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
          }
          const base = page.getViewport({ scale: 1 });
          // Sequential, bounded canvases avoid retaining all PDF pages in memory.
          const scale = Math.min(2.5, 2600 / Math.max(base.width, base.height));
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
    }
    return pages.join("\n");
  } finally {
    signal?.removeEventListener("abort", abort);
    if (ocr) await ocr.terminate();
    await task.destroy();
  }
}