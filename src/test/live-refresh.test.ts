import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRegionAnalytics } from "@/components/intelligent-review/useRegionAnalytics";

function fakeSupabase(state: { parsed: boolean }) {
  const calls = { uploads: 0 };
  const rows = (table: string) => {
    if (table === "official_reports") {
      calls.uploads++;
      return [{ id: "u1", region_code: "NCR", report_type: "CSOP", year: 2026, quarter: "Q3", file_name: "a.pdf", uploaded_at: new Date().toISOString(), status: "uploaded" }];
    }
    if (table === "idr_extractions") return state.parsed ? [{ upload_id: "u1", region_code: "NCR", year: 2026, quarter: "Q3", checks: [], review_status: "for_review" }] : [];
    return [];
  };
  const builder = (table: string) => {
    const q: any = { select: () => q, eq: () => q, then: (res: any, rej: any) => Promise.resolve({ data: rows(table), error: null }).then(res, rej) };
    return q;
  };
  return { client: { from: builder }, calls };
}

afterEach(() => vi.useRealTimers());

describe("Intelligent Data Review live refresh", () => {
  it("re-checks every 5 seconds until the parser has read the upload, then stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = { parsed: false };
    const { client, calls } = fakeSupabase(state);
    const { result } = renderHook(() => useRegionAnalytics({ supabase: client, regionCode: "NCR", year: 2026 }));
    await waitFor(() => expect(result.current.data?.documents[0]?.parseNote).toMatch(/updates automatically/));
    const first = calls.uploads;
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    expect(calls.uploads).toBe(first + 1);
    expect(result.current.loading).toBe(false); // silent refresh, no spinner

    state.parsed = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await waitFor(() => expect(result.current.data?.documents[0]?.parseNote).toBeNull());
    const afterParsed = calls.uploads;
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(calls.uploads).toBe(afterParsed); // stopped polling
  });
});
