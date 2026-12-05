/**
 * Batch PDF scanner (client-side only).
 *
 * Phase 1: scans pages 1-3 immediately.
 * Phase 2: scans the remaining pages in 5-page batches.
 *
 * pdfjs-dist is imported dynamically inside the function so that the
 * server-side render never loads it (pdfjs needs browser APIs).
 *
 * Install once:  npm install pdfjs-dist
 */

// ---------------------------------------------------------------------------
// EDIT THIS LIST: the 5 structural headings a regional draft must contain.
// Matching ignores case, extra spaces and line breaks.
// ---------------------------------------------------------------------------
export const REQUIRED_HEADINGS: string[] = [
  'HEADING ONE',
  'HEADING TWO',
  'HEADING THREE',
  'HEADING FOUR',
  'HEADING FIVE',
];

const INITIAL_PAGES = 3;
const BATCH_SIZE = 5;

export type ScanPhase = 'PHASE_1_INITIAL' | 'PHASE_2_BATCH';

export interface ScanProgress {
  phase: ScanPhase;
  currentBatch: number;
  totalBatches: number;
  percentComplete: number;
  processedPages: number;
  totalPages: number;
  detectedHeadings: string[];
}

export interface ScanResult {
  totalPages: number;
  foundHeadings: string[];
}

export interface ScanOptions {
  onProgress?: (progress: ScanProgress) => void;
  headings?: string[];
}

const normalize = (text: string): string =>
  text.toLowerCase().replace(/\s+/g, ' ').trim();

// Let the browser repaint between batches so the progress bar updates.
const yieldToUi = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

// Export helper expected by inspector components
export async function preloadPdfEngine(): Promise<void> {
  // Preload PDF worker / WASM resources if required, or return safely
  return;
}

export async function scanPdfInBatches(
  file: File,
  options: ScanOptions = {}
): Promise<ScanResult> {
  if (typeof window === 'undefined') {
    throw new Error('scanPdfInBatches can only run in the browser.');
  }

  const { onProgress, headings = REQUIRED_HEADINGS } = options;

  // Dynamic imports keep pdfjs out of the server bundle.
  const pdfjs = await import('pdfjs-dist');
  const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;

  const totalPages: number = pdf.numPages;
  const remainingPages = Math.max(0, totalPages - INITIAL_PAGES);
  const totalBatches = Math.ceil(remainingPages / BATCH_SIZE);

  const wanted = headings.map((h) => ({ label: h, key: normalize(h) }));
  const found = new Set<string>();
  let processedPages = 0;

  const scanPage = async (pageNumber: number): Promise<void> => {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = normalize(
      content.items.map((item: any) => ('str' in item ? item.str : '')).join(' ')
    );
    for (const h of wanted) {
      if (!found.has(h.label) && text.includes(h.key)) {
        found.add(h.label);
      }
    }
    page.cleanup();
    processedPages += 1;
  };

  const report = (phase: ScanPhase, currentBatch: number): void => {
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
    });
  };

  try {
    // Phase 1: first 3 pages
    report('PHASE_1_INITIAL', 0);
    const initialEnd = Math.min(INITIAL_PAGES, totalPages);
    for (let p = 1; p <= initialEnd; p++) {
      await scanPage(p);
    }
    report('PHASE_1_INITIAL', 0);
    await yieldToUi();

    // Phase 2: remaining pages in batches of 5
    for (let batch = 1; batch <= totalBatches; batch++) {
      const start = INITIAL_PAGES + (batch - 1) * BATCH_SIZE + 1;
      const end = Math.min(start + BATCH_SIZE - 1, totalPages);
      report('PHASE_2_BATCH', batch);
      for (let p = start; p <= end; p++) {
        await scanPage(p);
      }
      report('PHASE_2_BATCH', batch);
      await yieldToUi();
    }
  } finally {
    await pdf.destroy();
  }

  return { totalPages, foundHeadings: Array.from(found) };
}