import { REGIONS, type Quarter } from "./officialMatrixApi";

export interface ParsedReport {
  hash: string;
  textLength: number;
  reportType: string | undefined;
  regionCode: string | undefined;
  year: number | undefined;
  quarter: Quarter | undefined;
  reportingOffice: string;
  dateOfReport: string;
  summary: string;
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function extractPdfText(buf: ArrayBuffer): Promise<string> {
  // Loaded on demand so the server-side render never touches pdf.js.
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
  const pages = Math.min(pdf.numPages, 40);
  let text = "";
  for (let i = 1; i <= pages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text +=
      content.items.map((it) => ("str" in it ? it.str : "")).join(" ") + "\n";
  }
  return text;
}

async function extractDocxText(buf: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ arrayBuffer: buf });
  return result.value;
}

function firstIndex(text: string, re: RegExp): number {
  const m = re.exec(text);
  return m ? m.index : -1;
}

function detectReportType(text: string): string | undefined {
  const candidates: Array<[string, RegExp]> = [
    ["CSOP", /\bCSOP\b|community service[- ]oriented/i],
    ["RTCCPCJ", /\bRTCCPCJ\b/i],
    ["RCCPIP", /\bRCCPIP\b/i],
    ["AR", /\bannual report\b/i],
  ];
  let best: string | undefined;
  let bestIdx = Number.MAX_SAFE_INTEGER;
  for (const [name, re] of candidates) {
    const idx = firstIndex(text, re);
    if (idx >= 0 && idx < bestIdx) {
      best = name;
      bestIdx = idx;
    }
  }
  return best;
}

function detectRegion(text: string): string | undefined {
  const head = text.slice(0, 4000);
  let best: string | undefined;
  let bestIdx = Number.MAX_SAFE_INTEGER;
  for (const r of REGIONS) {
    const idx = firstIndex(head, r.match);
    if (idx >= 0 && idx < bestIdx) {
      best = r.code;
      bestIdx = idx;
    }
  }
  return best;
}

function detectYear(text: string): number | undefined {
  const counts = new Map<number, number>();
  for (const m of text.matchAll(/\b(20\d{2})\b/g)) {
    const y = Number(m[1]);
    counts.set(y, (counts.get(y) ?? 0) + 1);
  }
  let best: number | undefined;
  let bestCount = 0;
  for (const [y, c] of counts) {
    if (c > bestCount) {
      best = y;
      bestCount = c;
    }
  }
  return best;
}

function detectQuarter(text: string): Quarter | undefined {
  const words: Record<string, Quarter> = {
    "1st": "Q1", first: "Q1", "2nd": "Q2", second: "Q2",
    "3rd": "Q3", third: "Q3", "4th": "Q4", fourth: "Q4",
  };
  const w = /\b(1st|2nd|3rd|4th|first|second|third|fourth)\s+quarter\b/i.exec(text);
  if (w && w[1]) return words[w[1].toLowerCase()];
  const q = /\bQ([1-4])\b/.exec(text);
  if (q && q[1]) return `Q${q[1]}` as Quarter;
  return undefined;
}

function detectDate(text: string): string {
  const long =
    /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+20\d{2}\b/.exec(
      text,
    );
  if (long) return long[0];
  const short = /\b\d{1,2}\/\d{1,2}\/20\d{2}\b/.exec(text);
  return short ? short[0] : "";
}

function detectOffice(text: string): string {
  const m = /[A-Z][\w.-]*(?: [\w.-]+){0,6} (?:Police )?Regional (?:Police )?Office[\w -]{0,20}/.exec(
    text.slice(0, 3000),
  );
  return m ? m[0].replace(/\s+/g, " ").trim() : "";
}

function detectSummary(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const idx = flat.search(/summary/i);
  const start = idx >= 0 ? idx : 0;
  return flat.slice(start, start + 700).trim();
}

/** Reads the file, hashes it, and detects the details the checks compare against. */
export async function parseReport(file: File): Promise<ParsedReport> {
  const buf = await file.arrayBuffer();
  const hash = await sha256Hex(buf);

  const name = file.name.toLowerCase();
  let text = "";
  if (name.endsWith(".pdf")) text = await extractPdfText(buf);
  else if (name.endsWith(".docx")) text = await extractDocxText(buf);
  else throw new Error("Only PDF and DOCX files are supported.");

  return {
    hash,
    textLength: text.trim().length,
    reportType: detectReportType(text),
    regionCode: detectRegion(text),
    year: detectYear(text),
    quarter: detectQuarter(text),
    reportingOffice: detectOffice(text),
    dateOfReport: detectDate(text),
    summary: detectSummary(text),
  };
}
