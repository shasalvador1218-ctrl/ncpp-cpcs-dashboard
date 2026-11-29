import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegionalAccessModal } from "@/components/regional-access-modal";
import { extractReportText } from "@/lib/report-validation";

vi.mock("@/lib/report-validation", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/report-validation")>(),
  extractReportText: vi.fn().mockResolvedValue("Region I – Ilocos CSOP quarterly report"),
}));
afterEach(cleanup);
beforeEach(() => { vi.mocked(extractReportText).mockResolvedValue("Region I – Ilocos CSOP quarterly report"); });
function enterGateway() {
  const onOpenChange = vi.fn();
  render(<RegionalAccessModal open onOpenChange={onOpenChange} />);
  fireEvent.change(screen.getByLabelText("Regional Office Email Address"), { target: { value: "region1@napolcom.gov.ph" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "preview-only" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
  return onOpenChange;
}
function selectDetails() {
  for (const [label, value] of [["Regional Office", "Region I – Ilocos"], ["Report Quarter / Year", "Q1"], ["Year", "2026"]]) {
    if (label && value) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
}
function upload(file: File) { fireEvent.change(screen.getByLabelText("Upload report document"), { target: { files: [file] } }); }

describe("Self-check rules", () => {
  it.each([["Regional Office", "Region I – Ilocos", "Region II – Cagayan Valley"], ["Report Quarter / Year", "Q1", "Q2"], ["Year", "2026", "2027"]])("locks %s until reset", (label, value, next) => {
    enterGateway();
    const select = screen.getByLabelText(label);
    fireEvent.change(select, { target: { value } });
    expect(select).toBeDisabled();
    fireEvent.change(select, { target: { value: next } });
    expect(select).toHaveValue(value);
    fireEvent.click(screen.getByRole("button", { name: `Change / Reset ${label}` }));
    expect(select).toBeEnabled();
    expect(select).toHaveValue("");
    fireEvent.change(select, { target: { value: next } });
    expect(select).toHaveValue(next);
  });
  it("passes region alignment only after extracting the selected region from the file", async () => {
    enterGateway(); selectDetails(); upload(new File(["report"], "report.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    expect(extractReportText).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Change / Reset Regional Office" }));
    expect(screen.getByRole("status")).not.toHaveTextContent("Region Alignment — passed");
  });
  it("warns for a different region even when the filename claims the selected region", async () => {
    vi.mocked(extractReportText).mockResolvedValue("Region II – Cagayan Valley CSOP report");
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-Ilocos.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Name Mismatch / Not Found in Document"));
    expect(screen.getByRole("status")).toHaveTextContent("Selected Dropdown Region: Region I – Ilocos");
    expect(screen.getByRole("status")).toHaveTextContent("Detected Region in File: Region II – Cagayan Valley");
    expect(screen.getByRole("alert")).toHaveTextContent("Attached the proper CSOP Reports");
    expect(screen.getByRole("status")).not.toHaveTextContent("Section completion");
    expect(screen.getByRole("status")).toHaveTextContent("Completeness not passed");
  });
  it("blocks PDFs over 10 MB without reading and recovers only on a valid upload", async () => {
    vi.mocked(extractReportText).mockClear();
    enterGateway(); selectDetails();
    upload(new File([new Uint8Array(11 * 1024 * 1024)], "large.pdf"));
    expect(screen.getByRole("status")).toHaveTextContent("11.00 MB — exceeds the 10 MB cap");
    expect(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" })).toBeDisabled();
    expect(extractReportText).not.toHaveBeenCalled();
    upload(new File(["report"], "small.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    expect(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" })).toBeEnabled();
  });
  it("does not pass unreadable files", async () => {
    vi.mocked(extractReportText).mockRejectedValue(new Error("Unreadable"));
    enterGateway(); selectDetails(); upload(new File(["invalid pdf"], "report.pdf"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Completeness not passed"));
    expect(screen.getByRole("status")).not.toHaveTextContent("Region Alignment — passed");
  });
  it("clears files and selections after dismissal and ignores an in-flight read", async () => {
    let finish: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const onOpenChange = enterGateway(); selectDetails(); upload(new File(["report"], "report.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    finish("Region I – Ilocos");
    await waitFor(() => expect(screen.getByLabelText("Regional Office Email Address")).toHaveValue(""));
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });
  it("replaces a pending file without allowing its stale text or metadata to return", async () => {
    let finishOld: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
    enterGateway(); selectDetails(); upload(new File(["old"], "old.txt"));
    vi.mocked(extractReportText).mockResolvedValue("BARMM CSOP new report");
    upload(new File(["new"], "new.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Detected Region in File: BARMM"));
    finishOld("Region I – Ilocos CSOP old report");
    await waitFor(() => expect(screen.getByRole("status")).not.toHaveTextContent("old.txt"));
    expect(screen.getByRole("status")).not.toHaveTextContent("Region Alignment — passed");
  });
  it("discards pending results on a region change and rereads only the attached file", async () => {
    let finishOld: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
    enterGateway(); selectDetails(); upload(new File(["report"], "attached.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Change / Reset Regional Office" }));
    fireEvent.change(screen.getByLabelText("Regional Office"), { target: { value: "BARMM" } });
    finishOld("Region I – Ilocos CSOP stale text");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Awaiting document scan"));
    vi.mocked(extractReportText).mockResolvedValue("Region V - Bicol CSOP report");
    fireEvent.click(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Attached the proper CSOP Reports"));
    expect(screen.getByRole("status")).toHaveTextContent("Selected Dropdown Region: BARMM");
    expect(screen.getByRole("status")).toHaveTextContent("Detected Region in File: Region V – Bicol");
    expect(screen.getByRole("status")).not.toHaveTextContent("stale text");
  });
  it("blocks a missing region on attachment and on a new manual run", async () => {
    vi.mocked(extractReportText).mockResolvedValue("CSOP report with no region identifier");
    enterGateway(); selectDetails(); upload(new File(["report"], "report.txt"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Attached the proper CSOP Reports"));
    expect(screen.getByRole("status")).toHaveTextContent("Detected Region in File: Mismatched / Not Found");
    expect(screen.getByRole("status")).not.toHaveTextContent("Section completion");
    vi.mocked(extractReportText).mockResolvedValue("Region I – Ilocos CSOP corrected report");
    fireEvent.click(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    expect(screen.getByRole("status")).toHaveTextContent("Section completion");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("flags non-CSOP documents, blocks completeness, and shows the explicit status breakdown", async () => {
    vi.mocked(extractReportText).mockResolvedValue("Memorandum for Region I – Ilocos regarding office supplies and leave schedules.");
    enterGateway(); selectDetails(); upload(new File(["memo"], "memo.pdf"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The content of the attached report is NOT a CSOP Report. Please upload a valid CSOP Accomplishment Report."));
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Format & Integrity Check: PASSED (Valid PDF / Readability confirmed)");
    expect(status).toHaveTextContent("Document Content Check: FLAGGED — NOT A CSOP REPORT");
    expect(status).toHaveTextContent("Reason: Document lacks required CSOP accomplishment matrix elements and terminology.");
    expect(status).toHaveTextContent('Next Step: “Attached the proper CSOP Reports”');
    expect(status).toHaveTextContent("Completeness not passed");
    expect(status).not.toHaveTextContent("Section completion");
  });
  it("marks verified CSOP documents and proceeds with region alignment", async () => {
    vi.mocked(extractReportText).mockResolvedValue("Accomplishment Report on CSOP — Region I – Ilocos");
    enterGateway(); selectDetails(); upload(new File(["csop"], "csop-report.pdf"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Document Type: CSOP Report (Verified)"));
    expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed");
    expect(screen.getByRole("status")).toHaveTextContent("Local checks passed");
  });
  it("Clear removes all draft entries and a pending read without leaving the self-check", async () => {
    let finish: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    enterGateway(); selectDetails(); upload(new File(["report"], "report.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    finish("Region I – Ilocos stale text");
    for (const label of ["Regional Office", "Report Quarter / Year", "Year"]) {
      expect(screen.getByLabelText(label)).toHaveValue("");
      expect(screen.getByLabelText(label)).toBeEnabled();
    }
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Awaiting document scan"));
    expect(screen.queryByText("report.txt")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Completeness not passed"));
    expect(screen.getByRole("status")).not.toHaveTextContent("stale text");
  });
  it("Clear restores the default placeholder, drops every result, and unlocks all options", async () => {
    enterGateway(); selectDetails(); upload(new File(["report"], "report.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Awaiting document scan...");
    expect(status).toHaveTextContent("Select fields and upload a file to run completeness check.");
    for (const block of ["Report details", "Region Alignment", "Matched evidence", "File format & readability", "Section completion", "Official matrix logging", "Completeness not passed"]) {
      expect(status).not.toHaveTextContent(block);
    }
    for (const label of ["Regional Office", "Report Quarter / Year", "Year"]) {
      const select = screen.getByLabelText(label) as HTMLSelectElement;
      expect(select).toHaveValue("");
      expect(select).toBeEnabled();
      expect(Array.from(select.options).every(option => !option.disabled)).toBe(true);
    }
    expect(screen.getByLabelText("Upload report document")).toHaveValue("");
    expect(screen.queryByText("report.txt")).not.toBeInTheDocument();
    expect(screen.getByText("PDF (max. 10 MB) · DOCX · TXT (max. 20 MB)")).toBeInTheDocument();
  });
  it("Clear scrolls to the fresh form top rather than the empty results", async () => {
    enterGateway(); selectDetails(); upload(new File(["report"], "report.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    const modal = screen.getByRole("dialog");
    const scrollTo = vi.fn();
    modal.scrollTo = scrollTo;
    modal.scrollTop = 350;
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: "smooth" });
    expect(screen.getByLabelText("Regional Office")).toHaveValue("");
    expect(screen.getByLabelText("Regional Office")).toBeEnabled();
    expect(screen.getByLabelText("Upload report document")).toHaveValue("");
  });
  it("the results jump scrolls only the modal with space for its sticky header", async () => {
    enterGateway(); selectDetails(); upload(new File(["report"], "report.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    const modal = screen.getByRole("dialog");
    const target = screen.getByRole("region", { name: "Self-Check Results" });
    const header = modal.querySelector("header");
    if (!header) throw new Error("Missing modal header");
    Object.defineProperty(header, "offsetHeight", { configurable: true, value: 100 });
    vi.spyOn(modal, "getBoundingClientRect").mockReturnValue({ top: 20 } as DOMRect);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ top: 500 } as DOMRect);
    modal.scrollTop = 50;
    const scrollTo = vi.fn();
    modal.scrollTo = scrollTo;
    fireEvent.click(screen.getByRole("button", { name: "View Results" }));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 418, behavior: "smooth" });
  });
});
