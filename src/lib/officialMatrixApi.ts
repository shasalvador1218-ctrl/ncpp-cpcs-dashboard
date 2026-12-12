import { supabase } from "./supabaseClient";

export type ReportStatus = "for_review" | "uploaded" | "returned";
export type ReceiptStatus = "not_sent" | "sent" | "failed";
export type Quarter = "Q1" | "Q2" | "Q3" | "Q4";

export const QUARTERS: Quarter[] = ["Q1", "Q2", "Q3", "Q4"];
export const REPORT_TYPES = ["CSOP", "RTCCPCJ", "RCCPIP", "AR"] as const;

export interface Validator {
  email: string;
  full_name: string;
  /** Set for a Regional Office login: the only region this account may see. CPCS validators have none. */
  region_code?: string | null;
}

export interface OfficialReport {
  id: string;
  region_code: string;
  report_type: string;
  year: number;
  quarter: Quarter;
  file_name: string;
  file_path: string;
  file_hash: string;
  parsed_data: Record<string, string>;
  region_summary: string | null;
  status: ReportStatus;
  validator_email: string | null;
  validator_name: string | null;
  validator_comment: string | null;
  uploaded_at: string;
  reviewed_at: string | null;
  receipt_status: ReceiptStatus;
  receipt_sent_at: string | null;
  receipt_error: string | null;
}

export interface Region {
  code: string;
  name: string;
  /** Used to spot the region in the document text. */
  match: RegExp;
}

// Edit this list to match the official regions you use. The codes must match
// region_code in the region_contacts table.
export const REGIONS: Region[] = [
  { code: "NCR", name: "NCR", match: /\bNCR\b|national capital region/i },
  { code: "CAR", name: "CAR", match: /\bCAR\b|cordillera/ },
  { code: "R1", name: "Region I", match: /region\s*(?:1|i)\b/i },
  { code: "R2", name: "Region II", match: /region\s*(?:2|ii)\b/i },
  { code: "R3", name: "Region III", match: /region\s*(?:3|iii)\b/i },
  { code: "R4A", name: "Region IV-A", match: /region\s*(?:4a|iv-?a)\b|calabarzon/i },
  { code: "R4B", name: "MIMAROPA", match: /mimaropa|region\s*(?:4b|iv-?b)\b/i },
  { code: "R5", name: "Region V", match: /region\s*(?:5|v)\b/i },
  { code: "R6", name: "Region VI", match: /region\s*(?:6|vi)\b/i },
  { code: "R7", name: "Region VII", match: /region\s*(?:7|vii)\b/i },
  { code: "R8", name: "Region VIII", match: /region\s*(?:8|viii)\b/i },
  { code: "R9", name: "Region IX", match: /region\s*(?:9|ix)\b/i },
  { code: "R10", name: "Region X", match: /region\s*(?:10|x)\b/i },
  { code: "R11", name: "Region XI", match: /region\s*(?:11|xi)\b/i },
  { code: "R12", name: "Region XII", match: /region\s*(?:12|xii)\b/i },
  { code: "R13", name: "Region XIII (Caraga)", match: /caraga|region\s*(?:13|xiii)\b/i },
  { code: "BARMM", name: "BARMM", match: /barmm|bangsamoro/i },
  { code: "NIR", name: "NIR", match: /negros island region|\bNIR\b/ },
];

export function regionName(code: string): string {
  return REGIONS.find((r) => r.code === code)?.name ?? code;
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  });
}

export function currentQuarter(): Quarter {
  const q = Math.floor(new Date().getMonth() / 3);
  return QUARTERS[q] ?? "Q1";
}

// ---------------------------------------------------------------------------
// Sign-in verification
// ---------------------------------------------------------------------------

/** Returns the validator for the signed-in email, or null if not authorized. */
export async function fetchValidator(): Promise<Validator | null> {
  // A Regional Office email is never a CPCS validator, even if it is also listed in validators.
  if (await fetchRegionalUser()) return null;
  const { data, error } = await supabase
    .from("validators")
    .select("email, full_name")
    .eq("active", true)
    .maybeSingle();
  if (error || !data) return null;
  return data as Validator;
}

/** The signed-in Regional Office (regional_focal_persons), locked to its own region. */
export async function fetchRegionalUser(): Promise<Validator | null> {
  // CPCS validators may read the whole list, so always match the signed-in email.
  const { data: auth } = await supabase.auth.getUser();
  const email = auth.user?.email?.toLowerCase();
  if (!email) return null;
  const { data, error } = await supabase
    .from("regional_focal_persons")
    .select("email, full_name, region_code")
    .eq("email", email)
    .eq("active", true)
    .maybeSingle();
  if (error || !data) return null;
  return {
    email: data.email,
    full_name: data.full_name || `${regionName(data.region_code)} Regional Office`,
    region_code: data.region_code,
  };
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export async function listReports(year: number, quarter: Quarter): Promise<OfficialReport[]> {
  const { data, error } = await supabase
    .from("official_reports")
    .select("*")
    .eq("year", year)
    .eq("quarter", quarter)
    .order("uploaded_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as OfficialReport[];
}

export async function findDuplicateByHash(hash: string): Promise<OfficialReport | null> {
  const { data, error } = await supabase
    .from("official_reports")
    .select("*")
    .eq("file_hash", hash)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as OfficialReport | null) ?? null;
}

/**
 * Records already saved for this region, report type and period (by any validator).
 * Several validators may upload for the same period; each upload is kept as its own row.
 */
export async function findExistingForPeriod(
  regionCode: string,
  reportType: string,
  year: number,
  quarter: Quarter,
): Promise<OfficialReport[]> {
  const { data, error } = await supabase
    .from("official_reports")
    .select("*")
    .eq("region_code", regionCode)
    .eq("report_type", reportType)
    .eq("year", year)
    .eq("quarter", quarter)
    .order("uploaded_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as OfficialReport[];
}

export interface SaveReportInput {
  file: File;
  hash: string;
  regionCode: string;
  reportType: string;
  year: number;
  quarter: Quarter;
  parsedData: Record<string, string>;
  status: ReportStatus;
  comment: string | null;
  validator: Validator;
}

export async function saveReport(input: SaveReportInput): Promise<OfficialReport> {
  const safeName = input.file.name.replace(/[^\w.-]+/g, "_");
  const path = `${input.year}/${input.quarter}/${input.regionCode}/${input.hash.slice(0, 12)}-${safeName}`;

  const up = await supabase.storage
    .from("official-reports")
    .upload(path, input.file, { upsert: false });
  // The path includes the file hash, so an existing object is the identical file
  // (for example, left over after a record was deleted). Reuse it.
  if (up.error && !/already exists/i.test(up.error.message)) {
    throw new Error(`File upload failed: ${up.error.message}`);
  }

  const row = {
    region_code: input.regionCode,
    report_type: input.reportType,
    year: input.year,
    quarter: input.quarter,
    file_name: input.file.name,
    file_path: path,
    file_hash: input.hash,
    parsed_data: input.parsedData,
    // Filled in later from the Intelligent Data Review tab, after a validator approves the AI draft.
    region_summary: null,
    status: input.status,
    validator_email: input.validator.email,
    validator_name: input.validator.full_name,
    validator_comment: input.comment,
    reviewed_at: input.status === "for_review" ? null : new Date().toISOString(),
    receipt_status: "not_sent",
    receipt_sent_at: null,
    receipt_error: null,
  };

  // Always INSERT a new row. Earlier uploads for the same region/period (including
  // other validators' uploads) stay in the list. The exact same file is still
  // blocked by the unique file_hash (checked before saving in the Upload tab).
  const { data, error } = await supabase
    .from("official_reports")
    .insert(row)
    .select("*")
    .single();
  if (error) {
    if (/official_reports_file_hash_key/i.test(error.message)) {
      throw new Error("This exact file is already in the matrix.");
    }
    if (/official_reports_region_code_report_type_year_quarter_key/i.test(error.message)) {
      throw new Error(
        "A report for this region and period is already on file, and a second upload is not allowed yet. Please contact the administrator.",
      );
    }
    throw new Error(error.message);
  }
  return data as OfficialReport;
}

export async function updateStatus(
  id: string,
  status: ReportStatus,
  comment: string | null,
  validator: Validator,
): Promise<OfficialReport> {
  const { data, error } = await supabase
    .from("official_reports")
    .update({
      status,
      validator_comment: comment,
      validator_email: validator.email,
      validator_name: validator.full_name,
      reviewed_at: status === "for_review" ? null : new Date().toISOString(),
      receipt_status: "not_sent",
      receipt_sent_at: null,
      receipt_error: null,
    })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as OfficialReport;
}

// ---------------------------------------------------------------------------
// Auto-reply email (Edge Function)
// ---------------------------------------------------------------------------

export interface ReceiptPreview {
  to: string;
  subject: string;
  text: string;
}

async function fnErrorMessage(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = (await ctx.json()) as { error?: string };
      if (body.error) return body.error;
    } catch {
      /* fall through */
    }
  }
  return error instanceof Error ? error.message : "Request failed.";
}

export async function previewReceipt(reportId: string): Promise<ReceiptPreview> {
  const { data, error } = await supabase.functions.invoke("send-region-receipt", {
    body: { report_id: reportId, preview: true },
  });
  if (error) throw new Error(await fnErrorMessage(error));
  return data as ReceiptPreview;
}

export async function sendReceipt(reportId: string): Promise<void> {
  const { error } = await supabase.functions.invoke("send-region-receipt", {
    body: { report_id: reportId },
  });
  if (error) throw new Error(await fnErrorMessage(error));
}