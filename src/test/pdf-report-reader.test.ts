import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractPdfText, needsPageOcr } from "@/lib/pdf-report-reader";
import { checkRegionAlignment } from "@/lib/report-validation";

const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(), createWorker: vi.fn(), recognize: vi.fn(), terminate: vi.fn(), destroy: vi.fn(),
}));
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: mocks.getDocument }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/pdf-worker.mjs" }));
vi.mock("tesseract.js", () => ({ OEM: { LSTM_ONLY: 1 }, createWorker: mocks.createWorker }));

function setupPages(texts: string[]) {
  const pages = texts.map(text => ({
    getTextContent: vi.fn().mockResolvedValue({ items: [{ str: text }] }),
    getViewport: vi.fn().mockReturnValue({ width: 600, height: 800 }),
    render: vi.fn().mockReturnValue({ promise: Promise.resolve() }),
    cleanup: vi.fn(),
  }));
  mocks.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: pages.length, getPage: async (number: number) => pages[number - 1] }), destroy: mocks.destroy });
  return pages;
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.createWorker.mockResolvedValue({ recognize: mocks.recognize, terminate: mocks.terminate });
  mocks.recognize.mockResolvedValue({ data: { text: "Region: National Capital Region\n3rd Quarter, CY 2025\nNCRPO\nNAPOLCOM NCR" } });
});

describe("Local PDF text extraction and OCR", () => {
  it("OCRs empty and short pages but not a sufficient text layer", () => {
    expect(needsPageOcr(" ")).toBe(true);
    expect(needsPageOcr("3rd Quarter, CY 2025")).toBe(true);
    expect(needsPageOcr("a".repeat(80))).toBe(false);
  });
  it("reads all pages and OCRs only scanned/short pages, preserving NCR evidence", async () => {
    const pages = setupPages(["Activity details ".repeat(15), " ", "3rd Quarter, CY 2025"]);
    const text = await extractPdfText(new ArrayBuffer(1));
    expect(pages.every(page => page.getTextContent.mock.calls.length === 1)).toBe(true);
    expect(mocks.recognize).toHaveBeenCalledTimes(2);
    expect(mocks.createWorker).toHaveBeenCalledTimes(1);
    expect(mocks.createWorker).toHaveBeenCalledWith("eng", 1, expect.objectContaining({ cacheMethod: "none", langPath: new URL("/ocr/", window.location.origin).href }));
    expect(checkRegionAlignment(text, "National Capital Region (NCR)").passed).toBe(true);
    expect(text).toContain("3rd Quarter, CY 2025");
    expect(mocks.terminate).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
    expect(pages.every(page => page.cleanup.mock.calls.length === 1)).toBe(true);
  });
  it("OCRs only the first maxOcrPages scanned pages", async () => {
    const pages = setupPages(["", "", "", "", "", ""]);
    await extractPdfText(new ArrayBuffer(1), { maxOcrPages: 3 });
    expect(mocks.recognize).toHaveBeenCalledTimes(3);
    expect(pages.slice(3).every(page => page.render.mock.calls.length === 0)).toBe(true);
  });
  it("does not load OCR when every page has enough readable text", async () => {
    setupPages(["NAPOLCOM NCR " + "Report details ".repeat(12)]);
    expect(await extractPdfText(new ArrayBuffer(1))).toContain("NAPOLCOM NCR");
    expect(mocks.createWorker).not.toHaveBeenCalled();
  });
  it("blocks a conflicting region recovered from a scanned page", async () => {
    setupPages(["NAPOLCOM NCR " + "Report details ".repeat(12), ""]);
    mocks.recognize.mockResolvedValue({ data: { text: "Region II - Cagayan Valley" } });
    const text = await extractPdfText(new ArrayBuffer(1));
    expect(checkRegionAlignment(text, "National Capital Region (NCR)").passed).toBe(false);
  });
  it("does not infer a region if OCR finds none", async () => {
    setupPages([""]);
    mocks.recognize.mockResolvedValue({ data: { text: "3rd Quarter, CY 2025" } });
    expect(checkRegionAlignment(await extractPdfText(new ArrayBuffer(1)), "National Capital Region (NCR)").passed).toBe(false);
  });
  it("fails closed and releases resources when OCR fails", async () => {
    const pages = setupPages([""]);
    mocks.recognize.mockRejectedValue(new Error("OCR unavailable"));
    await expect(extractPdfText(new ArrayBuffer(1))).rejects.toThrow("OCR unavailable");
    expect(mocks.destroy).toHaveBeenCalled();
    expect(mocks.terminate).toHaveBeenCalled();
    expect(pages[0]?.cleanup).toHaveBeenCalled();
  });
  it("cancels a pending OCR initialization without returning stale text", async () => {
    setupPages([""]);
    const controller = new AbortController();
    mocks.createWorker.mockImplementation(async () => {
      controller.abort();
      return { recognize: mocks.recognize, terminate: mocks.terminate };
    });
    await expect(extractPdfText(new ArrayBuffer(1), { signal: controller.signal })).rejects.toThrow();
    expect(mocks.recognize).not.toHaveBeenCalled();
    expect(mocks.terminate).toHaveBeenCalled();
  });
  it("reports key pages first, then automatically finds matches on remaining pages", async () => {
    const pages = setupPages([
      "General report details ".repeat(6),
      "General report details ".repeat(6),
      "General report details ".repeat(6),
      "General report details ".repeat(6),
      "NAPOLCOM NCR CSOP " + "Report details ".repeat(12),
    ]);
    const events: string[] = [];
    const progress: string[] = [];
    pages[3]?.getTextContent.mockImplementation(async () => {
      events.push("page 4");
      return { items: [{ str: "General report details ".repeat(6) }] };
    });
    const text = await extractPdfText(new ArrayBuffer(1), {
      onProgress: message => progress.push(message),
      onKeyPages: snapshot => {
        events.push("key pages");
        expect(snapshot.pagesRead).toBe(3);
        expect(snapshot.totalPages).toBe(5);
        expect(checkRegionAlignment(snapshot.text, "National Capital Region (NCR)").passed).toBe(false);
      },
    });
    expect(events).toEqual(["key pages", "page 4"]);
    expect(progress).toContain("Checking key pages (1–3 of 5)…");
    expect(progress.some(message => message.includes("Scanning remaining pages"))).toBe(true);
    expect(checkRegionAlignment(text, "National Capital Region (NCR)").passed).toBe(true);
    expect(pages.every(page => page.getTextContent.mock.calls.length === 1)).toBe(true);
  });
  it("reuses one OCR worker and a moderate canvas scale across all remaining pages", async () => {
    const pages = setupPages(["", "", "", "", ""]);
    await extractPdfText(new ArrayBuffer(1));
    expect(mocks.createWorker).toHaveBeenCalledTimes(1);
    expect(mocks.recognize).toHaveBeenCalledTimes(5);
    for (const page of pages) expect(page.getViewport).toHaveBeenCalledWith({ scale: 2 });
  });
});