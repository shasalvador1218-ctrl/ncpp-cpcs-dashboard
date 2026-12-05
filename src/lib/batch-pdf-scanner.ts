/**
 * Batch PDF scanner (client-side only).
 *
 * 1. Pages 1-3: read the text layer; if a page has none (scanned PDF),
 *    OCR only the header band at the top of the page. Stops early.
 * 2. Pages 4+: text layer only (no OCR), only if headings are still missing.
 *
 * pdfjs-dist and tesseract.js are imported dynamically so the server
 * render never loads them.
 */

// Each key is a required section. Each value lists the wordings that count.
// Text is lowercased with collapsed spaces before matching, so write
// patterns in lowercase. Patterns are loose on purpose because OCR is noisy.
export const HEADING_RULES: Record<string, (string | RegExp)[]> = {
  'Title and Description': [
    /title\s+and\s+desc/,
    /oject\s*\/\s*activities/,
    /program\s*\/?\s*project/,
  ],
  'Lead and Support Agencies': [
    /lead\s+and/,
    /support\s+agencies/,
    /agencies\s*\//,
  ],
  'Objectives': [/objectives?/],
  'Period Covered': [
    /period\s+covered/,
    /date\s+started/,
    /date\s+completed/,
  ],
  'Accomplishments/Progress Made': [
    /accomplishments?\s*[\/!]/,
    /progress\s+made/,
  ],
  'Assessment/Evaluation': [
    /assessment\s*[\/!]/,
    /evaluation/,
  ],
};

export const REQUIRED_HEADINGS: string[] = Object.keys(HEADING_RULES);

const INITIAL_PAGES = 3;
const BATCH_SIZE = 5; // only so currentBatch/totalBatches stay meaningful
const CONCURRENCY = 4;
const MIN_TEXT_CHARS = 40; // below this, a page is treated as "no text layer"
const OCR_SCALE = 2; // about 144 dpi, enough for header text
const HEADER_BAND = 0.33; // OCR only the top third of the page

export type ScanPhase = 'PHASE_1_INITIAL' | 'PHASE_2_BATCH';

export interface ScanProgress {
  phase: ScanPhase;
  currentBatch: number;
  totalBatches: number;
  percentComplete: number;
  processedPages: number;
  totalPages: number;
  detectedHeadings: string[];
  usingOcr: boolean;
}

export interface ScanResult {
  totalPages: number;
  foundHeadings: string[];
  earlyExit: boolean;
  /** Pages with (almost) no text layer. */
  pagesWithoutText: number[];
  /** True if any page had to be read with OCR. */
  usedOcr: boolean;
  /** True if OCR was needed but could not load (offline, blocked, etc.). */
  ocrUnavailable: boolean;
}

export interface ScanOptions {
  onProgress?: (progress: ScanProgress) => void;
  headings?: string[];
  signal?: AbortSignal;
}

const normalize = (text: string): string =>
  text.toLowerCase().replace(/\s+/g, ' ').trim();

const abortError = () => new DOMException('Scan aborted', 'AbortError');

// ---- pdf.js: load once ------------------------------------------------------
let enginePromise: Promise<typeof import('pdfjs-dist')> | null = null;

function loadEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      const pdfjs = await import('pdfjs-dist');
      const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
      return pdfjs;
    })();
  }
  return enginePromise;
}

// ---- OCR worker: create once, reuse ----------------------------------------
type OcrWorker = import('tesseract.js').Worker;
let ocrPromise: Promise<OcrWorker> | null = null;

function getOcrWorker(): Promise<OcrWorker> {
  if (!ocrPromise) {
    ocrPromise = (async () => {
      const t = performance.now();
      const { createWorker } = await import('tesseract.js');
      // "fast" language data: smaller download and quicker recognition
      const worker = await createWorker('eng', 1, {
        langPath: 'https://tessdata.projectnaptha.com/4.0.0_fast',
      });
      // 6 = treat the image as one block of text; worked best on the table headers
      await worker.setParameters({ tessedit_pageseg_mode: '6' as any });
      console.log(`[scan] OCR worker ready in ${Math.round(performance.now() - t)} ms`);
      return worker;
    })();
    ocrPromise.catch(() => {
      ocrPromise = null; // allow a retry on the next scan
    });
  }
  return ocrPromise;
}

// Call on panel mount: loads pdf.js and warms the OCR worker in the background.
export async function preloadPdfEngine(): Promise<void> {
  if (typeof window === 'undefined') return;
  getOcrWorker().catch(() => {}); // don't block, don't fail the page
  await loadEngine();
}

async function ocrHeaderBand(page: any, signal?: AbortSignal): Promise<string> {
  const viewport = page.getViewport({ scale: OCR_SCALE }); // respects page rotation
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height * HEADER_BAND); // shorter canvas = top band only
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const t0 = performance.now();
  await page.render({ canvasContext: ctx, viewport }).promise;
  const t1 = performance.now();
  if (signal?.aborted) throw abortError();

  const worker = await getOcrWorker();
  const t2 = performance.now();
  const { data } = await worker.recognize(canvas);
  const t3 = performance.now();
  console.log(
    `[scan] render ${Math.round(t1 - t0)} ms | waited for worker ${Math.round(t2 - t1)} ms | OCR ${Math.round(t3 - t2)} ms`
  );

  canvas.width = 0; // release the bitmap memory
  return data.text;
}

// ---- result cache -----------------------------------------------------------
const cache = new Map<string, ScanResult>();

export async function scanPdfInBatches(
  file: File,
  options: ScanOptions = {}
): Promise<ScanResult> {
  if (typeof window === 'undefined') {
    throw new Error('scanPdfInBatches can only run in the browser.');
  }

  const { onProgress, headings = REQUIRED_HEADINGS, signal } = options;

  const cacheKey = `${file.name}:${file.size}:${file.lastModified}:${headings.join('|')}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  if (signal?.aborted) throw abortError();

  const pdfjs = await loadEngine();
  const data = new Uint8Array(await file.arrayBuffer());

  const pdf = await pdfjs.getDocument({
    data,
    disableAutoFetch: true,
    disableStream: true,
    isEvalSupported: false,
  }).promise;

  const totalPages: number = pdf.numPages;
  const remainingPages = Math.max(0, totalPages - INITIAL_PAGES);
  const totalBatches = Math.ceil(remainingPages / BATCH_SIZE);

  const wanted = headings.map((label) => ({
    label,
    rules: HEADING_RULES[label] ?? [label],
  }));
  const found = new Set<string>();
  const pagesWithoutText: number[] = [];
  let processedPages = 0;
  let usedOcr = false;
  let ocrUnavailable = false;

  const allFound = () => found.size === wanted.length;

  const report = (phase: ScanPhase): void => {
    const currentBatch =
      phase === 'PHASE_1_INITIAL'
        ? 0
        : Math.ceil(Math.max(0, processedPages - INITIAL_PAGES) / BATCH_SIZE);
    onProgress?.({
      phase,
      currentBatch,
      totalBatches,
      percentComplete: totalPages
        ? Math.round((processedPages / totalPages) * 100)
        : 100,
      processedPages,
      totalPages,
      detectedHeadings: Array.from(found),
      usingOcr: usedOcr,
    });
  };

  const checkText = (text: string) => {
    for (const h of wanted) {
      if (found.has(h.label)) continue;
      const hit = h.rules.some((r) =>
        typeof r === 'string' ? text.includes(normalize(r)) : r.test(text)
      );
      if (hit) found.add(h.label);
    }
  };

  // Read one page: text layer first, OCR the header band only if allowed.
  const readPage = async (
    pageNumber: number,
    phase: ScanPhase,
    allowOcr: boolean
  ): Promise<string> => {
    if (signal?.aborted) throw abortError();
    const page = await pdf.getPage(pageNumber);
    try {
      const content = await page.getTextContent();
      let text = normalize(
        content.items.map((item: any) => ('str' in item ? item.str : '')).join(' ')
      );
      if (text.length < MIN_TEXT_CHARS) {
        pagesWithoutText.push(pageNumber);
        if (allowOcr) {
          usedOcr = true;
          report(phase); // lets the UI show "reading scanned pages"
          try {
            text = normalize(await ocrHeaderBand(page, signal));
          } catch (err) {
            if ((err as DOMException).name === 'AbortError') throw err;
            console.warn('OCR failed:', err);
            ocrUnavailable = true;
            text = '';
          }
        }
      }
      return text;
    } finally {
      page.cleanup();
    }
  };

  let earlyExit = false;

  try {
    // Phase 1: pages 1-3 in order (the OCR worker handles one page at a time),
    // stopping the moment everything is found.
    report('PHASE_1_INITIAL');
    const initialEnd = Math.min(INITIAL_PAGES, totalPages);
    for (let p = 1; p <= initialEnd && !allFound(); p++) {
      checkText(await readPage(p, 'PHASE_1_INITIAL', true));
      processedPages += 1;
      report('PHASE_1_INITIAL');
    }

    // Phase 2: remaining pages, text layer only, small pool
    if (!allFound() && totalPages > INITIAL_PAGES) {
      let next = INITIAL_PAGES + 1;
      const lane = async () => {
        while (next <= totalPages && !allFound()) {
          const p = next++;
          checkText(await readPage(p, 'PHASE_2_BATCH', false));
          processedPages += 1;
          report('PHASE_2_BATCH');
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, lane));
    }

    earlyExit = allFound() && processedPages < totalPages;
    if (earlyExit) {
      processedPages = totalPages; // jump the bar to 100%
      report(totalPages > INITIAL_PAGES ? 'PHASE_2_BATCH' : 'PHASE_1_INITIAL');
    }
  } finally {
    await pdf.destroy();
  }

  pagesWithoutText.sort((a, b) => a - b);
  const result: ScanResult = {
    totalPages,
    foundHeadings: Array.from(found),
    earlyExit,
    pagesWithoutText,
    usedOcr,
    ocrUnavailable,
  };
  if (!ocrUnavailable) cache.set(cacheKey, result); // don't cache a failed OCR run
  return result;
}