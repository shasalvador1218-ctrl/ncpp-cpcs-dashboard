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
  it.each(["BARMM-report.pdf", "generic-report.docx", "Region-II-report.txt"])("aborts mismatched filename %s before any extraction", async name => {
    vi.mocked(extractReportText).mockClear();
    enterGateway(); selectDetails(); upload(new File(["report"], name));
    expect(screen.getByRole("alert")).toHaveTextContent("Filename Region Mismatch:");
    expect(screen.getByRole("status")).toHaveTextContent("Format Integrity Check: PASSED");
    expect(screen.getByRole("status")).toHaveTextContent("Filename Alignment Check: FAILED (Region mismatch between dropdown and file name)");
    expect(screen.getByRole("status")).toHaveTextContent("Action Required: Select the correct region or upload the matching regional report.");
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "false");
    fireEvent.click(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" }));
    expect(extractReportText).not.toHaveBeenCalled();
  });
  it("continues scanning on matching filenames and still validates document contents", async () => {
    vi.mocked(extractReportText).mockClear();
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-CSOP.pdf"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Local checks passed"));
    expect(extractReportText).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: "Region-I-CSOP.pdf" }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    vi.mocked(extractReportText).mockResolvedValue("BARMM CSOP report");
    upload(new File(["different region"], "Region-I-CSOP.txt"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Attached the proper CSOP Reports"));
    expect(screen.getByRole("status")).not.toHaveTextContent("Local checks passed");
  });
  it("clears filename errors on replacement, selection reset, and Clear", async () => {
    enterGateway(); selectDetails(); upload(new File(["report"], "BARMM.pdf"));
    expect(screen.getByRole("alert")).toHaveTextContent("Filename Region Mismatch");
    fireEvent.click(screen.getByRole("button", { name: "Change / Reset Regional Office" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Regional Office"), { target: { value: "BARMM" } });
    vi.mocked(extractReportText).mockResolvedValue("BARMM CSOP report");
    fireEvent.click(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Local checks passed"));
    upload(new File(["report"], "generic.pdf"));
    expect(screen.getByRole("alert")).toHaveTextContent("Filename Region Mismatch");
    upload(new File(["report"], "BARMM-report.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Local checks passed"));
    upload(new File(["report"], "generic.pdf"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Awaiting document scan");
    expect(screen.getByLabelText("Regional Office")).toHaveValue("");
  });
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
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    expect(extractReportText).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Change / Reset Regional Office" }));
    expect(screen.getByRole("status")).not.toHaveTextContent("Region Alignment — passed");
  });
  it("offers NIR – Negros Island Region in the dropdown and validates its files", async () => {
    enterGateway();
    expect(screen.getByRole("option", { name: "NIR – Negros Island Region" })).toBeInTheDocument();
    vi.mocked(extractReportText).mockResolvedValue("NIR – Negros Island Region CSOP quarterly report");
    for (const [label, value] of [["Regional Office", "NIR – Negros Island Region"], ["Report Quarter / Year", "Q1"], ["Year", "2026"]] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    upload(new File(["report"], "NIR-csop.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    expect(screen.getByRole("status")).toHaveTextContent("Detected Region in File: NIR – Negros Island Region");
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
    upload(new File([new Uint8Array(11 * 1024 * 1024)], "Region-I-large.pdf"));
    expect(screen.getByRole("status")).toHaveTextContent("11.00 MB — exceeds the 10 MB cap");
    expect(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" })).toBeDisabled();
    expect(extractReportText).not.toHaveBeenCalled();
    upload(new File(["report"], "Region-I-small.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed"));
    expect(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" })).toBeEnabled();
  });
  it("does not pass unreadable files", async () => {
    vi.mocked(extractReportText).mockRejectedValue(new Error("Unreadable"));
    enterGateway(); selectDetails(); upload(new File(["invalid pdf"], "Region-I-report.pdf"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Completeness not passed"));
    expect(screen.getByRole("status")).not.toHaveTextContent("Region Alignment — passed");
  });
  it("clears files and selections after dismissal and ignores an in-flight read", async () => {
    let finish: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const onOpenChange = enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    finish("Region I – Ilocos");
    await waitFor(() => expect(screen.getByLabelText("Regional Office Email Address")).toHaveValue(""));
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });
  it("replaces a pending file without allowing its stale text or metadata to return", async () => {
    let finishOld: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
    enterGateway(); selectDetails(); upload(new File(["old"], "Region-I-old.txt"));
    vi.mocked(extractReportText).mockResolvedValue("BARMM CSOP new report");
    upload(new File(["new"], "Region-I-new.txt"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Detected Region in File: BARMM"));
    finishOld("Region I – Ilocos CSOP old report");
    await waitFor(() => expect(screen.getByRole("status")).not.toHaveTextContent("Region-I-old.txt"));
    expect(screen.getByRole("status")).not.toHaveTextContent("Region Alignment — passed");
  });
  it("discards pending results on a region change and rereads only the attached file", async () => {
    let finishOld: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-attached.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Change / Reset Regional Office" }));
    fireEvent.change(screen.getByLabelText("Regional Office"), { target: { value: "BARMM" } });
    finishOld("Region I – Ilocos CSOP stale text");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Awaiting document scan"));
    vi.mocked(extractReportText).mockResolvedValue("Region V - Bicol CSOP report");
    upload(new File(["replacement"], "BARMM-attached.txt"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Attached the proper CSOP Reports"));
    expect(screen.getByRole("status")).toHaveTextContent("Selected Dropdown Region: BARMM");
    expect(screen.getByRole("status")).toHaveTextContent("Detected Region in File: Region V – Bicol");
    expect(screen.getByRole("status")).not.toHaveTextContent("stale text");
  });
  it("blocks a missing region on attachment and on a new manual run", async () => {
    vi.mocked(extractReportText).mockResolvedValue("CSOP report with no region identifier");
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.txt"));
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
    enterGateway(); selectDetails(); upload(new File(["memo"], "Region-I-memo.pdf"));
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
    enterGateway(); selectDetails(); upload(new File(["csop"], "Region-I-csop-report.pdf"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Document Type: CSOP Report (Verified)"));
    expect(screen.getByRole("status")).toHaveTextContent("Region Alignment — passed");
    expect(screen.getByRole("status")).toHaveTextContent("Local checks passed");
  });
  it("Clear removes all draft entries and a pending read without leaving the self-check", async () => {
    let finish: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    finish("Region I – Ilocos stale text");
    for (const label of ["Regional Office", "Report Quarter / Year", "Year"]) {
      expect(screen.getByLabelText(label)).toHaveValue("");
      expect(screen.getByLabelText(label)).toBeEnabled();
    }
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Awaiting document scan"));
    expect(screen.queryByText("Region-I-report.txt")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "RUN COMPLETENESS CHECK" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Completeness not passed"));
    expect(screen.getByRole("status")).not.toHaveTextContent("stale text");
  });
  it("Clear restores the default placeholder, drops every result, and unlocks all options", async () => {
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.txt"));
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
    expect(screen.queryByText("Region-I-report.txt")).not.toBeInTheDocument();
    expect(screen.getByText("PDF (max. 10 MB) · DOCX · TXT (max. 20 MB)")).toBeInTheDocument();
  });
  it("Clear scrolls to the fresh form top rather than the empty results", async () => {
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.txt"));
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
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.txt"));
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
  it("shows positive key-page findings without declaring a final pass during remaining-page scanning", async () => {
    let finish: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementation((_file, options) => {
      options?.onKeyPages?.({ text: "Region I – Ilocos CSOP quarterly report", pagesRead: 3, totalPages: 8 });
      return new Promise(resolve => { finish = resolve; });
    });
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.pdf"));
    const status = screen.getByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Selected region found on key pages"));
    expect(status).toHaveTextContent("CSOP indicators found on key pages: CSOP");
    expect(status).toHaveTextContent("Key-page feedback · pages 1–3 of 8");
    expect(status).not.toHaveTextContent("Local checks passed");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    finish("Region I – Ilocos CSOP quarterly report");
    await waitFor(() => expect(status).toHaveTextContent("Local checks passed"));
  });
  it("withholds mismatch warnings until remaining pages finish", async () => {
    let finish: (text: string) => void = () => {};
    vi.mocked(extractReportText).mockImplementation((_file, options) => {
      options?.onKeyPages?.({ text: "General notes with no confirmed region", pagesRead: 3, totalPages: 6 });
      return new Promise(resolve => { finish = resolve; });
    });
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.pdf"));
    const status = screen.getByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Region match not confirmed on key pages yet"));
    expect(status).toHaveTextContent("checking remaining pages before any mismatch warning");
    expect(status).not.toHaveTextContent("Mismatched / Not Found");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    finish("Region I – Ilocos CSOP quarterly report");
    await waitFor(() => expect(status).toHaveTextContent("Region Alignment — passed"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("ignores key-page callbacks after Clear cancels their scan generation", async () => {
    let finish: (text: string) => void = () => {};
    let notifyStaleKeyPages = () => {};
    vi.mocked(extractReportText).mockImplementation((_file, options) => {
      notifyStaleKeyPages = () => options?.onKeyPages?.({ text: "Region I – Ilocos CSOP stale report", pagesRead: 3, totalPages: 9 });
      return new Promise(resolve => { finish = resolve; });
    });
    enterGateway(); selectDetails(); upload(new File(["report"], "Region-I-report.pdf"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    notifyStaleKeyPages();
    finish("Region I – Ilocos CSOP stale report");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Awaiting document scan"));
    expect(screen.getByRole("status")).not.toHaveTextContent("Key-page feedback");
    expect(screen.getByRole("status")).not.toHaveTextContent("stale report");
  });
});
