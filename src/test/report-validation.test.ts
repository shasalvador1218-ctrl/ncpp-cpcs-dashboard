import { describe, expect, it } from "vitest";
import { REGIONS, PDF_MAX_BYTES, checkFilenameRegionAlignment, checkRegionAlignment, classifyCsopDocument, validateReportFile } from "@/lib/report-validation";
describe("Filename region pre-validation", () => {
  it.each([
    ["NCR", "National Capital Region (NCR)"], ["CAR", "Cordillera Administrative Region (CAR)"],
    ["BARMM", "BARMM"], ["Region_V", "Region V – Bicol"],
    ["NIR", "NIR – Negros Island Region"], ["NIRO", "NIR – Negros Island Region"],
    ["Negros-Island-Region", "NIR – Negros Island Region"], ["Negros_Group_of_Islands", "NIR – Negros Island Region"],
    ["Region_IV-A", "Region IV-A – CALABARZON"], ["region_4_b", "Region IV-B – MIMAROPA"],
  ])("accepts filename alias %s", (alias, region) => {
    expect(checkFilenameRegionAlignment(`${alias}_CSOP_Q1_2026.pdf`, region).passed).toBe(true);
  });
  it.each(REGIONS)("accepts the selected region's full filename label %s", region => {
    expect(checkFilenameRegionAlignment(`${region}_report.docx`, region).passed).toBe(true);
  });
  it("rejects missing, different, embedded, or conflicting regional names", () => {
    expect(checkFilenameRegionAlignment("report.pdf", "BARMM").passed).toBe(false);
    expect(checkFilenameRegionAlignment("Region_V.pdf", "BARMM").passed).toBe(false);
    expect(checkFilenameRegionAlignment("ANCRPOX.pdf", "National Capital Region (NCR)").passed).toBe(false);
    expect(checkFilenameRegionAlignment("NCR_Region_III.pdf", "National Capital Region (NCR)").passed).toBe(false);
    expect(checkFilenameRegionAlignment("Region_IV-B.pdf", "Region IV-A – CALABARZON").passed).toBe(false);
    expect(checkFilenameRegionAlignment("BARMM.pdf", "").passed).toBe(false);
  });
});
describe("Document region alignment", () => {
  it.each(["National Capital Region", "NCR", "NCRPO", "NAPOLCOM NCR", "Metro Manila"])("accepts NCR alias %s and retains evidence", alias => {
    const result = checkRegionAlignment(`Region: ${alias}\n3rd Quarter, CY 2025`, "National Capital Region (NCR)");
    expect(result.passed).toBe(true);
    expect(result.detected).toEqual(["National Capital Region (NCR)"]);
    expect(result.evidence).toContain(alias);
  });
  it("does not mistake embedded acronym fragments for NCR", () => {
    expect(checkRegionAlignment("ANCRPOX unrelated text", "National Capital Region (NCR)").passed).toBe(false);
  });
  it("rejects an explicit conflicting region even with an NCR alias", () => {
    expect(checkRegionAlignment("NAPOLCOM NCR and Region III", "National Capital Region (NCR)").passed).toBe(false);
  });
  it("normalizes OCR whitespace and spaced regional hyphens", () => {
    expect(checkRegionAlignment("Region: National\nCapital   Region", "National Capital Region (NCR)").passed).toBe(true);
    expect(checkRegionAlignment("Region IV — A report", "Region IV-A – CALABARZON").passed).toBe(true);
  });
  it.each(["Negros Island Region", "NIR", "NIRO", "Negros Group of Islands"])("accepts NIR alias %s and retains evidence", alias => {
    const result = checkRegionAlignment(`Region: ${alias}\n3rd Quarter, CY 2025`, "NIR – Negros Island Region");
    expect(result.passed).toBe(true);
    expect(result.detected).toEqual(["NIR – Negros Island Region"]);
    expect(result.evidence).toContain(alias);
  });
  it("does not treat Negros province wording as the Negros Island Region", () => {
    expect(checkRegionAlignment("Negros Occidental CSOP report", "NIR – Negros Island Region").passed).toBe(false);
    expect(checkRegionAlignment("Region VI – Western Visayas quarterly report", "NIR – Negros Island Region").passed).toBe(false);
  });
  it("rejects a conflicting region listed beside NIR", () => {
    expect(checkRegionAlignment("NIR and Region VI report", "NIR – Negros Island Region").passed).toBe(false);
  });
  it.each(REGIONS)("matches the explicit dropdown name %s", region => {
    expect(checkRegionAlignment(`Quarterly report: ${region}`, region).passed).toBe(true);
  });
  it("accepts case-insensitive numeric and roman identifiers", () => {
    expect(checkRegionAlignment("NAPOLCOM region 1 quarterly report", "Region I – Ilocos").passed).toBe(true);
    expect(checkRegionAlignment("regional office REGION XI", "Region XI – Davao").passed).toBe(true);
  });
  it("rejects omission instead of inferring a region", () => {
    expect(checkRegionAlignment("Community activity summary", "Region I – Ilocos").passed).toBe(false);
  });
  it("rejects a different explicit region", () => {
    const result = checkRegionAlignment("Region II report", "Region I – Ilocos");
    expect(result.passed).toBe(false);
    expect(result.detected).toEqual(["Region II – Cagayan Valley"]);
  });
  it("does not confuse roman prefixes or IV-A and IV-B", () => {
    expect(checkRegionAlignment("Region XIII", "Region I – Ilocos").detected).toEqual(["Region XIII – Caraga"]);
    expect(checkRegionAlignment("Region IV-B report", "Region IV-A – CALABARZON").passed).toBe(false);
  });
  it("flags conflicting regions even if the selected name is present", () => {
    expect(checkRegionAlignment("Region I and Region II report", "Region I – Ilocos").passed).toBe(false);
  });
});
describe("Report upload size rules", () => {
  it("caps PDF files at exactly 10 MB", () => {
    expect(PDF_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(validateReportFile({ name: "report.PDF", size: 10 * 1024 * 1024 })).toBeNull();
    expect(validateReportFile({ name: "report.pdf", size: 10 * 1024 * 1024 + 1 })).not.toBeNull();
  });
  it.each(["pdf", "docx", "txt"])("allows a valid %s document", extension => {
    expect(validateReportFile({ name: `report.${extension}`, size: 100 })).toBeNull();
  });
});
describe("CSOP document content classification", () => {
  it.each([
    "Accomplishment Report on CSOP for Q1 2026",
    "Community and Service-Oriented Policing quarterly matrix",
    "Regional CSOP summary",
  ])("classifies documents containing CSOP terminology (%s)", text => {
    const result = classifyCsopDocument(text);
    expect(result.isCsop).toBe(true);
    expect(result.matchedIndicators.length).toBeGreaterThan(0);
  });
  it("classifies documents with standard CSOP matrix headers", () => {
    const result = classifyCsopDocument("Lead and Support Agencies | Objectives | Accomplishments/Progress Made | Assessment/Evaluation");
    expect(result.isCsop).toBe(true);
    expect(result.matchedIndicators).toEqual(["Lead and Support Agencies", "Objectives", "Accomplishments/Progress Made", "Assessment/Evaluation"]);
  });
  it("flags unrelated memos and generic documents as non-CSOP", () => {
    expect(classifyCsopDocument("Memorandum: Office supply inventory and quarterly objectives for staff meeting.").isCsop).toBe(false);
    expect(classifyCsopDocument("Transmittal letter forwarding regional attendance sheets for Region I.").isCsop).toBe(false);
  });
});
