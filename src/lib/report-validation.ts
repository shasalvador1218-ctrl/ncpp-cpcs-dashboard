export const REGIONS = ["National Capital Region (NCR)", "Cordillera Administrative Region", "Regional Office I", "Regional Office II" , "Regional Office III ", "CALABARZON", "MIMAROPA", "Regional Office V", "Regional Office VI", "Regional Office VII", "NIR – Negros Island Region", "Regional Office VIII", "Regional Office IX", "Regional Office X", "Regional Office XI", "Regional Office XII", "Regional OFfice XIII", "BARMM"];
export const PDF_MAX_BYTES = 10 * 1024 * 1024;
const aliases = [
  ["National Capital Region (NCR)", "NCR", "NCRPO", "NAPOLCOM NCR", "Metro Manila"], ["Cordillera Administrative Region"],
  ["Region I", "Region 1", "Ilocos"], ["Region II", "Region 2", "Cagayan Valley"],
  ["Region III", "Region 3", "Central Luzon"], ["Region IV-A", "Region IVA", "Region 4-A", "Region 4A", "CALABARZON"],
  ["Region IV-B", "Region IVB", "Region 4-B", "Region 4B", "MIMAROPA"],
  ["Region V", "Region 5", "Bicol", "REGIONAL OFFICE No.5", "REGIONAL OFFICE V"], ["Region VI", "Region 6", "Western Visayas"],
  ["Region VII", "Region 7", "Central Visayas"], ["Negros Island Region", "NIR", "NIRO", "Negros Group of Islands", "Negros Island"], ["Region VIII", "Region 8", "Eastern Visayas"],
  ["Region IX", "Region 9", "Zamboanga Peninsula"], ["Region X", "Region 10", "Northern Mindanao"],
  ["Region XI", "Region 11", "Davao"], ["Region XII", "Region 12", "SOCCSKSARGEN"],
  ["Region XIII", "Region 13", "Caraga"], ["BARMM", "Bangsamoro Autonomous Region in Muslim Mindanao"],
];
export type RegionAlignment = { passed: boolean; detected: string[]; evidence: string };
export type CsopClassification = { isCsop: boolean; matchedIndicators: string[] };
export type ReportYearCheck = { passed: boolean; detected: string[]; evidence: string };
const csopPrimaryTerms: [string, RegExp][] = [
  ["CSOP", /\bCSOP\b/i],
  ["Community and Service-Oriented Policing", /\bCommunity\s+(?:and\s+)?Service[-\s]+Oriented\s+Policing\b/i],
  ["Accomplishment Report on CSOP", /\bAccomplishment\s+Report\s+on\s+CSOP\b/i],
];
const csopMatrixHeaders: [string, RegExp][] = [
  ["Lead and Support Agencies", /\bLead\s+and\s+Support\s+Agencies\b/i],
  ["Objectives", /\bObjectives\b/i],
  ["Accomplishments/Progress Made", /\bAccomplishments\s*\/\s*Progress\s+Made\b/i],
  ["Assessment/Evaluation", /\bAssessment\s*\/\s*Evaluation\b/i],
];
export function classifyCsopDocument(text: string): CsopClassification {
  const normalized = text.normalize("NFKC").replace(/[–—−]/g, "-").replace(/\s+/g, " ").trim();
  const primary = csopPrimaryTerms.filter(([, pattern]) => pattern.test(normalized)).map(([label]) => label);
  const headers = csopMatrixHeaders.filter(([, pattern]) => pattern.test(normalized)).map(([label]) => label);
  return {
    isCsop: primary.length > 0 || headers.length >= 2,
    matchedIndicators: [...primary, ...headers],
  };
}
type YearMatch = { year: string; at: number; text: string; evidence: string };
const reportingYearContext = /\b(?:CY|Calendar\s+Year|Quarter|Annual|Accomplishment\s+Report|Reporting\s+(?:Period|Year)|Report\s+Year)\b/i;
const descriptiveYearBefore = /\b(?:grand\s+prize|winner|award(?:ed|s|citation)?|best\s+practices|historical|background|program\s+(?:title|description)|project\s+(?:title|description)|annex(?:es)?|citation|founded|established|launched)\b[^.\n]{0,80}$/i;
const descriptiveYearAfter = /^[ \t]*(?:annex(?:es)?|award(?:s|citation)?|citation|historical\s+background|program\s+description|project\s+description)\b/i;
const monthName = "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.?|Apr\\.?|Jun\\.?|Jul\\.?|Aug\\.?|Sept?\\.?|Oct\\.?|Nov\\.?|Dec\\.?)";

function isDescriptiveYear(text: string, at: number, end: number): boolean {
  return descriptiveYearBefore.test(text.slice(Math.max(0, at - 100), at)) || descriptiveYearAfter.test(text.slice(end, end + 60));
}
function extractHeaderYears(header: string): YearMatch[] {
  const matches: YearMatch[] = [];
  const pattern = /\b(20\d{2})\b/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(header)) !== null) {
    const year = match[1];
    if (!year) continue;
    const at = match.index;
    const end = at + match[0].length;
    const before = header.slice(Math.max(0, at - 100), at);
    const context = header.slice(Math.max(0, at - 100), Math.min(header.length, end + 40));
    const explicitCy = /(?:\bCY|\bCalendar\s+Year)\s*$/i.test(before);
    if ((!explicitCy && !reportingYearContext.test(context)) || isDescriptiveYear(header, at, end)) continue;
    matches.push({ year, at, text: match[0], evidence: header.slice(Math.max(0, at - 40), Math.min(header.length, end + 80)) });
  }
  return matches;
}
function tableDelimiter(line: string): RegExp | null {
  if (line.includes("\t")) return /\t/;
  if (line.includes("|")) return /\s*\|\s*/;
  return /\S\s{2,}\S/.test(line) ? /\s{2,}/ : null;
}
function extractCompletionCellYears(cell: string, at: number): YearMatch[] {
  const matches: YearMatch[] = [];
  const pattern = new RegExp(`\\b(?:${monthName}\\s+)?(20\\d{2})\\b`, "gi");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(cell)) !== null) {
    const year = match[1];
    if (!year) continue;
    const end = match.index + match[0].length;
    if (isDescriptiveYear(cell, match.index, end)) continue;
    matches.push({ year, at: at + match.index, text: match[0], evidence: cell.trim() });
  }
  return matches;
}
function extractCompletionYears(text: string): YearMatch[] {
  const matches: YearMatch[] = [];
  const lines = text.split("\n");
  let offset = 0;
  let activeColumn: { delimiter: RegExp; index: number } | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    const header = /\bCovered\s+Date\s+Completed\b/i.exec(trimmed);
    if (header) {
      const delimiter = tableDelimiter(trimmed);
      const cells = delimiter ? trimmed.split(delimiter).map(cell => cell.trim()) : [];
      const index = cells.findIndex(cell => /^Covered\s+Date\s+Completed$/i.test(cell));
      activeColumn = delimiter && index >= 0 ? { delimiter, index } : null;
      // Also support a labelled value on the header line itself.
      const value = trimmed.slice(header.index + header[0].length).replace(/^\s*[:\-]\s*/, "");
      if (!delimiter || index < 0) matches.push(...extractCompletionCellYears(value, offset + header.index + header[0].length));
    } else if (activeColumn && trimmed) {
      const cells = trimmed.split(activeColumn.delimiter).map(cell => cell.trim());
      const cell = cells[activeColumn.index];
      if (cell) matches.push(...extractCompletionCellYears(cell, offset));
    }
    offset += line.length + 1;
  }
  return matches;
}
export function checkReportYear(text: string, selected: string): ReportYearCheck {
  const normalized = text.normalize("NFKC").replace(/[–—−]/g, "-").replace(/\r/g, "").trim();
  const tableHeader = /\bCovered\s+Date\s+Completed\b/i.exec(normalized);
  const header = tableHeader
    ? normalized.slice(0, tableHeader.index)
    : normalized.split("\n").slice(0, 12).join("\n").slice(0, 1600);
  const headerMatches = extractHeaderYears(header);
  const completionMatches = extractCompletionYears(normalized);
  const matches = [...headerMatches, ...completionMatches];
  const detected = [...new Set(matches.map(match => match.year))];
  const first = headerMatches.find(match => match.year === selected) ?? headerMatches[0]
    ?? completionMatches.find(match => match.year === selected) ?? completionMatches[0];
  return {
    // A completion column cannot substitute for a missing report header year.
    passed: Boolean(selected) && headerMatches.length > 0 && detected.length === 1 && detected[0] === selected,
    detected,
    evidence: first?.evidence ?? normalized.slice(0, 160),
  };
}
export function checkRegionAlignment(text: string, selected: string): RegionAlignment {
  const normalized = text.normalize("NFKC").replace(/[–—−]/g, "-").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();
  const matches = REGIONS.flatMap((region, index) => {
    const match = aliases[index]?.flatMap(alias => {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
      const found = new RegExp(`\\b${escaped}\\b(?![A-Za-z0-9]|[-]\\s*[AB]\\b)`, "i").exec(normalized);
      return found ? [{ region, at: found.index, text: found[0] }] : [];
    }).sort((a, b) => a.at - b.at)[0];
    return match ? [match] : [];
  });
  const detected = matches.map(match => match.region);
  const first = matches.find(match => match.region === selected) ?? matches[0];
  return {
    passed: Boolean(selected) && detected.includes(selected) && detected.every(region => region === selected),
    detected,
    evidence: first ? normalized.slice(Math.max(0, first.at - 40), first.at + first.text.length + 80) : normalized.slice(0, 160),
  };
}
export function checkFilenameRegionAlignment(filename: string, selected: string): RegionAlignment {
  // Filenames use underscores/hyphens as word separators; retain IV-A/IV-B identifiers.
  const text = filename.replace(/\.[^.]+$/, "").normalize("NFKC").replace(/[–—−]/g, "-")
    .replace(/[_-]+/g, " ").replace(/\b(region\s+(?:iv|4))\s+([ab])\b/gi, "$1-$2");
  return checkRegionAlignment(text, selected);
}
export function validateReportFile(file: { name: string; size: number }): string | null {
  if (!/\.(pdf|docx|txt)$/i.test(file.name)) return "Choose a PDF, DOCX, or TXT document.";
  if (file.size <= 0) return "The document is empty.";
  if (/\.pdf$/i.test(file.name) && file.size > PDF_MAX_BYTES) return `PDF size: ${(file.size / 1024 / 1024).toFixed(2)} MB — exceeds the 10 MB cap. Validation blocked; upload a PDF at or below 10 MB.`;
  if (!/\.pdf$/i.test(file.name) && file.size > 20 * 1024 * 1024) return "Choose a DOCX or TXT document at or below 20 MB.";
  return null;
}
export async function extractReportText(file: File, options: import("./pdf-report-reader").ReportReadOptions = {}): Promise<string> {
  options.signal?.throwIfAborted();
  const buffer = await file.arrayBuffer();
  options.signal?.throwIfAborted();
  if (/\.txt$/i.test(file.name)) return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  if (/\.docx$/i.test(file.name)) {
    const mammoth = await import("mammoth");
    return (await mammoth.extractRawText({ arrayBuffer: buffer })).value;
  }
  const { extractPdfText } = await import("./pdf-report-reader");
  return extractPdfText(buffer, options);
}
