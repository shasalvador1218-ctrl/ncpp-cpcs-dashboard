export const REGIONS = ["National Capital Region (NCR)", "Cordillera Administrative Region (CAR)", "Region I – Ilocos", "Region II – Cagayan Valley", "Region III – Central Luzon", "Region IV-A – CALABARZON", "Region IV-B – MIMAROPA", "Region V – Bicol", "Region VI – Western Visayas", "Region VII – Central Visayas", "NIR – Negros Island Region", "Region VIII – Eastern Visayas", "Region IX – Zamboanga Peninsula", "Region X – Northern Mindanao", "Region XI – Davao", "Region XII – SOCCSKSARGEN", "Region XIII – Caraga", "BARMM"];
export const PDF_MAX_BYTES = 10 * 1024 * 1024;
const aliases = [
  ["National Capital Region", "NCR", "NCRPO", "NAPOLCOM NCR", "Metro Manila"], ["Cordillera Administrative Region", "CAR"],
  ["Region I", "Region 1", "Ilocos"], ["Region II", "Region 2", "Cagayan Valley"],
  ["Region III", "Region 3", "Central Luzon"], ["Region IV-A", "Region IVA", "Region 4-A", "Region 4A", "CALABARZON"],
  ["Region IV-B", "Region IVB", "Region 4-B", "Region 4B", "MIMAROPA"],
  ["Region V", "Region 5", "Bicol"], ["Region VI", "Region 6", "Western Visayas"],
  ["Region VII", "Region 7", "Central Visayas"], ["Negros Island Region", "NIR", "NIRO", "Negros Group of Islands", "Negros Island"], ["Region VIII", "Region 8", "Eastern Visayas"],
  ["Region IX", "Region 9", "Zamboanga Peninsula"], ["Region X", "Region 10", "Northern Mindanao"],
  ["Region XI", "Region 11", "Davao"], ["Region XII", "Region 12", "SOCCSKSARGEN"],
  ["Region XIII", "Region 13", "Caraga"], ["BARMM", "Bangsamoro Autonomous Region in Muslim Mindanao"],
];
export type RegionAlignment = { passed: boolean; detected: string[]; evidence: string };
export type CsopClassification = { isCsop: boolean; matchedIndicators: string[] };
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
