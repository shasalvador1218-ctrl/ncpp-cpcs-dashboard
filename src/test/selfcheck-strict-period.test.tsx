import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegionalAccessModal } from "@/components/regional-access-modal";
import { checkFilenamePeriod, checkReportPeriodYear, checkReportQuarter, extractReportText } from "@/lib/report-validation";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabaseClient", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/lib/report-validation", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/report-validation")>()),
  extractReportText: vi.fn(),
}));

const NCR = "National Capital Region (NCR)";
const MESSAGE = "Review the file attached for some mismatch information and reupload the correct file.";
const report = (period: string) =>
  `NATIONAL POLICE COMMISSION\nNational Capital Region (NCR)\nCOMMUNITY AND SERVICE-ORIENTED POLICING (CSOP) SYSTEM\nQUARTERLY MONITORING REPORT\nReporting Period: ${period}\nII. STATUS OF CSOP IMPLEMENTATION\n`;

afterEach(cleanup);
beforeEach(() => {
  vi.mocked(extractReportText).mockReset();
  invoke.mockReset().mockResolvedValue({ data: { sent: false, error: "test" }, error: null });
});

function openSelfCheck(quarter = "Q3", year = "2026") {
  render(<RegionalAccessModal open onOpenChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Regional Office Email Address"), { target: { value: "napolcomict@gmail.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "x" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
  fireEvent.change(screen.getByLabelText("Regional Office"), { target: { value: NCR } });
  fireEvent.change(screen.getByLabelText("Report Quarter / Year"), { target: { value: quarter } });
  fireEvent.change(screen.getByLabelText("Year"), { target: { value: year } });
}
const upload = (name: string) =>
  fireEvent.change(screen.getByLabelText("Upload report document"), { target: { files: [new File(["x"], name)] } });

describe("strict region / quarter / year mismatch", () => {
  it("passes a matching NCR Q3 2026 report", async () => {
    vi.mocked(extractReportText).mockResolvedValue(report("3rd Quarter CY 2026"));
    openSelfCheck();
    upload("NCR_CSOP Report 3rd Qtr CY 2026.pdf");
    await waitFor(() => expect(screen.getByText("Local checks passed")).toBeInTheDocument());
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });

  it("stops before scanning when the file name states another quarter", () => {
    openSelfCheck();
    upload("NCR_CSOP Report 2nd Qtr CY 2026.pdf");
    expect(screen.getByRole("alertdialog")).toHaveTextContent(MESSAGE);
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Q2");
    expect(extractReportText).not.toHaveBeenCalled();
  });

  it("stops before scanning when the file name states another year", () => {
    openSelfCheck();
    upload("NCR_CSOP Report 3rd Qtr CY 2025.pdf");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("2025");
    expect(extractReportText).not.toHaveBeenCalled();
  });

  it("stops scanning as soon as the first pages state another quarter", async () => {
    vi.mocked(extractReportText).mockImplementation(async (_f, opts) => {
      opts?.onKeyPages?.({ text: report("July 2026 - September 2026"), pagesRead: 2, totalPages: 9 } as never);
      opts?.signal?.throwIfAborted();
      return report("July 2026 - September 2026");
    });
    openSelfCheck("Q2");
    upload("NCR_CSOP Report.pdf");
    await waitFor(() => expect(screen.getByRole("alertdialog")).toHaveTextContent(MESSAGE));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("selected Q2, but the file shows Q3");
    expect(screen.queryByText("Local checks passed")).not.toBeInTheDocument();
  });

  it("flags a year mismatch found in the document after the full scan", async () => {
    vi.mocked(extractReportText).mockResolvedValue(report("3rd Quarter CY 2025"));
    openSelfCheck();
    upload("NCR_CSOP Report.pdf");
    await waitFor(() => expect(screen.getByRole("alertdialog")).toHaveTextContent("selected 2026, but the file shows 2025"));
    expect(screen.queryByText("Local checks passed")).not.toBeInTheDocument();
  });

  it("Reupload file closes the notice", async () => {
    openSelfCheck();
    upload("NCR_CSOP Report 2nd Qtr CY 2026.pdf");
    fireEvent.click(screen.getByRole("button", { name: /Reupload file/ }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });
});

describe("period not stated in the report", () => {
  it("waits for the region to confirm the period before sending, then sends with the note flags", async () => {
    vi.mocked(extractReportText).mockResolvedValue(report("3rd Quarter"));
    openSelfCheck();
    upload("NCR_CSOP Report 3rd Qtr.pdf");
    await waitFor(() => expect(screen.getByText(/does not state its year/)).toBeInTheDocument());
    expect(invoke).not.toHaveBeenCalled();
    const send = screen.getByRole("button", { name: "Confirm and send" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText(/I confirm this report covers/)).toHaveTextContent("3rd Quarter CY 2026");
    fireEvent.click(send);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0]?.[1]).toMatchObject({
      body: { period_unstated: ["year"], period_confirmed: true, quarter: "Q3", year: "2026" },
    });
  });

  it("sends straight away when quarter and year are both stated", async () => {
    vi.mocked(extractReportText).mockResolvedValue(report("3rd Quarter CY 2026"));
    openSelfCheck();
    upload("NCR_CSOP Report 3rd Qtr CY 2026.pdf");
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0]?.[1]).toMatchObject({ body: { period_unstated: [], period_confirmed: false } });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});

describe("period detection helpers", () => {
  it("reads common quarter forms", () => {
    for (const p of ["3rd Quarter", "Third Quarter CY 2026", "Q3 2026", "July 2026 - September 2026", "January to September 2026", "3rd Qtr"]) {
      expect(checkReportQuarter(report(p), "Q3").status).toBe("match");
    }
    expect(checkReportQuarter(report("2nd Quarter"), "Q3").status).toBe("mismatch");
    expect(checkReportQuarter("No period here", "Q3").status).toBe("not_stated");
  });
  it("reads years and ignores submission dates", () => {
    expect(checkReportPeriodYear(report("3rd Quarter CY 2026"), "2026").status).toBe("match");
    expect(checkReportPeriodYear(report("3rd Quarter"), "2026").status).toBe("not_stated");
    expect(checkFilenamePeriod("20261005-CSOP-3rd Quarter Report.pdf", "Q3", "2026")).toEqual({ quarterConflict: [], yearConflict: [] });
  });
});
