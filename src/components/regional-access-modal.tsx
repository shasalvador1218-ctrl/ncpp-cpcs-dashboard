import napolcomSeal from '../assets/napolcom.png';
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { z } from "zod";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileSearch,
  FileUp,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
  RotateCcw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  REGIONS,
  checkFilenamePeriod,
  checkFilenameRegionAlignment,
  checkRegionAlignment,
  checkReportPeriodYear,
  checkReportQuarter,
  classifyCsopDocument,
  extractReportText,
  validateReportFile,
  type CsopClassification,
  type PeriodCheck,
  type RegionAlignment,
} from "@/lib/report-validation";
import { supabase } from "@/lib/supabaseClient";

const SUBMISSION_EMAIL = "cppd.cpcs@napolcom.gov.ph";
const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const;
const YEARS = ["2025", "2026", "2027", "2028"] as const;

const emailSchema = z
  .string()
  .trim()
  .min(1, "Regional Office Email Address is required.")
  .max(255)
  .pipe(z.email("Enter a valid email address."));
const passwordSchema = z.string().min(1, "Enter a demo password to continue.").max(128);
const selectionSchema = z.object({
  region: z.enum(REGIONS),
  quarter: z.enum(QUARTERS),
  year: z.enum(YEARS),
});


type ScanResult = {
  selectionsComplete: boolean;
  fileName: string | null;
  quarter: string;
  year: string;
  region: string;
  csop: CsopClassification;
  alignment: RegionAlignment;
  quarterCheck: PeriodCheck;
  yearCheck: PeriodCheck;
  readable: boolean;
  readError: string;
};

type ConfirmationState =
  | { status: "idle" }
  | { status: "awaiting_confirmation"; missing: string[] }
  | { status: "sending" }
  | { status: "sent"; to: string; subject: string; text: string; checkedAt: string; replyTo: string }
  | { status: "not_sent"; message: string };

/** Reads the error message an Edge Function returned with a non-2xx status. */
async function functionErrorMessage(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = (await ctx.json()) as { error?: string };
      if (body.error) return body.error;
    } catch {
      /* fall through */
    }
  }
  return error instanceof Error ? error.message : "Could not send the confirmation email.";
}

const MISMATCH_MESSAGE =
  "Review the file attached for some mismatch information and reupload the correct file.";

type MismatchNotice = { fileName: string; reasons: string[] };

/** Lists what the file states that differs from the Regional Office / quarter / year selected. */
function describeMismatches(
  selected: { region: string; quarter: string; year: string },
  checks: { region?: RegionAlignment; quarter?: PeriodCheck; year?: PeriodCheck },
): string[] {
  const reasons: string[] = [];
  const { region, quarter, year } = checks;
  if (region && region.detected.length > 0 && !region.passed) {
    const other = region.detected.filter(r => r !== selected.region);
    reasons.push(`Regional Office: selected "${selected.region.trim()}", but the file shows ${other.map(r => `"${r.trim()}"`).join(", ") || "another region"}.`);
  }
  if (quarter?.status === "mismatch") {
    reasons.push(`Report Quarter: selected ${selected.quarter}, but the file shows ${quarter.detected.filter(q => q !== selected.quarter).join(", ")}.`);
  }
  if (year?.status === "mismatch") {
    reasons.push(`Year: selected ${selected.year}, but the file shows ${year.detected.filter(y => y !== selected.year).join(", ")}.`);
  }
  return reasons;
}

type KeyPagePreview = {
  csop: CsopClassification;
  alignment: RegionAlignment;
  pagesRead: number;
  totalPages: number;
};

const fieldClass =
  "mt-2 h-11 w-full rounded-md border border-gold/25 bg-panel-solid px-3 text-sm text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold/50";
const actionClass =
  "h-auto min-h-11 whitespace-normal bg-(image:--gradient-cta) px-5 py-3 font-bold text-glow-foreground shadow-(--shadow-cta) hover:brightness-110";
const ghostGoldClass = "text-gold hover:bg-gold/10 hover:text-gold";

function fileFormatLabel(fileName: string | null): string {
  if (!fileName) return "Document";
  if (/\.pdf$/i.test(fileName)) return "PDF";
  if (/\.docx$/i.test(fileName)) return "DOCX";
  if (/\.txt$/i.test(fileName)) return "TXT";
  return "Document";
}

function LockedSelection({
  id,
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: readonly string[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0">
      <div className="flex min-h-8 items-center justify-between gap-1">
        <Label htmlFor={id}>{label}</Label>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Change / Reset ${label}`}
            title={`Change / Reset ${label}`}
            onClick={() => onChange("")}
            className={`h-8 w-8 shrink-0 ${ghostGoldClass}`}
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        )}
      </div>
      <select
        id={id}
        value={value}
        disabled={Boolean(value)}
        onChange={event => {
          if (!value) onChange(event.target.value);
        }}
        className={`${fieldClass} disabled:cursor-not-allowed disabled:bg-foreground/5 disabled:text-muted-foreground`}
      >
        <option value="" disabled={Boolean(value)}>
          {placeholder}
        </option>
        {options.map(option => (
          <option key={option} disabled={Boolean(value) && option !== value}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

function CloseDialogButton() {
  return (
    <DialogPrimitive.Close asChild>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Close"
        className={`absolute right-3 top-3 z-20 border border-gold/25 bg-panel-solid ${ghostGoldClass}`}
      >
        <X />
      </Button>
    </DialogPrimitive.Close>
  );
}

function SubmissionEmailNote({ className = "" }: { className?: string }) {
  return (
    <>
      Final reports must be forwarded and submitted to{" "}
      <span className={`break-all font-semibold text-gold ${className}`}>{SUBMISSION_EMAIL}</span>.
    </>
  );
}

export function RegionalAccessModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [step, setStep] = React.useState<"gateway" | "selfcheck">("gateway");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");
  const [region, setRegion] = React.useState("");
  const [quarter, setQuarter] = React.useState("");
  const [year, setYear] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [fileError, setFileError] = React.useState("");
  const [filenameMismatch, setFilenameMismatch] = React.useState(false);
  const [scan, setScan] = React.useState<"idle" | "scanning" | "done">("idle");
  const [result, setResult] = React.useState<ScanResult | null>(null);
  const [readProgress, setReadProgress] = React.useState("");
  const [keyPagePreview, setKeyPagePreview] = React.useState<KeyPagePreview | null>(null);
  const [evidenceOpen, setEvidenceOpen] = React.useState(false);
  const [confirmation, setConfirmation] = React.useState<ConfirmationState>({ status: "idle" });
  const confirmedResult = React.useRef<ScanResult | null>(null);
  const [emailPopupOpen, setEmailPopupOpen] = React.useState(false);
  const [mismatchNotice, setMismatchNotice] = React.useState<MismatchNotice | null>(null);
  // Set when the region ticks "I confirm this report covers …" for a report that does not state its quarter/year.
  const [periodConfirmed, setPeriodConfirmed] = React.useState(false);
  const [periodTick, setPeriodTick] = React.useState(false);

  const readController = React.useRef<AbortController | null>(null);
  const generation = React.useRef(0);
  const panel = React.useRef<HTMLDivElement>(null);
  const content = React.useRef<HTMLDivElement>(null);
  const results = React.useRef<HTMLElement>(null);
  const upload = React.useRef<HTMLInputElement>(null);

  const scrollModalTo = React.useCallback((top: number) => {
    const modal = content.current;
    if (!modal) return;
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (modal.scrollTo) modal.scrollTo({ top, behavior });
    else modal.scrollTop = top;
  }, []);

  const viewResults = () => {
    const modal = content.current;
    const target = results.current;
    if (!modal || !target) return;
    const headerHeight = modal.querySelector("header")?.offsetHeight ?? 0;
    scrollModalTo(modal.scrollTop + target.getBoundingClientRect().top - modal.getBoundingClientRect().top - headerHeight - 12);
  };

  const stopScan = React.useCallback(() => {
    generation.current += 1;
    readController.current?.abort();
    readController.current = null;
  }, []);

  const clearReview = React.useCallback(() => {
    stopScan();
    setResult(null);
    setScan("idle");
    setFileError("");
    setFilenameMismatch(false);
    setReadProgress("");
    setKeyPagePreview(null);
    setEvidenceOpen(false);
    setConfirmation({ status: "idle" });
    setEmailPopupOpen(false);
    setPeriodConfirmed(false);
    setPeriodTick(false);
  }, [stopScan]);

  const clearDraft = React.useCallback(() => {
    clearReview();
    setRegion("");
    setQuarter("");
    setYear("");
    setFile(null);
    setError("");
    setMismatchNotice(null);
    if (upload.current) upload.current.value = "";
    scrollModalTo(0);
  }, [clearReview, scrollModalTo]);

  React.useEffect(() => () => stopScan(), [stopScan]);
  React.useEffect(() => {
    if (step === "selfcheck") panel.current?.focus();
  }, [step]);

  // Closing the modal signs out of the self-check; "Clear" only resets the draft and keeps the sign-in email.
  const reset = React.useCallback(() => {
    clearDraft();
    setEmail("");
    setPassword("");
    setStep("gateway");
  }, [clearDraft]);

  React.useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const proceed = (event: React.FormEvent) => {
    event.preventDefault();
    const parsedEmail = emailSchema.safeParse(email);
    if (!parsedEmail.success) {
      setError(parsedEmail.error.issues[0]?.message ?? "Enter a valid email address.");
      return;
    }
    const parsedPassword = passwordSchema.safeParse(password);
    if (!parsedPassword.success) {
      setError(parsedPassword.error.issues[0]?.message ?? "Enter a demo password.");
      return;
    }
    // Presentation-only gateway: never send, persist, or claim to authenticate credentials.
    setEmail(parsedEmail.data);
    setPassword("");
    setError("");
    setStep("selfcheck");
  };

  const run = async (document: File | null = file) => {
    clearReview();
    const current = generation.current;
    const invalid = document ? validateReportFile(document) : fileError;
    if (invalid) {
      setFileError(invalid);
      return;
    }
    const selectionsComplete = selectionSchema.safeParse({ region, quarter, year }).success;
    if (document && !selectionsComplete) {
      setFileError("Select the Regional Office, Report Quarter and Year first, then run the check.");
      return;
    }

    // Removes the rejected file so the region has to attach the correct one.
    const rejectFile = (reasons: string[]) => {
      setFile(null);
      if (upload.current) upload.current.value = "";
      setMismatchNotice({ fileName: document?.name ?? "", reasons });
    };

    // Synchronous gate: do not allocate a controller or load document readers/OCR on mismatch.
    if (document) {
      const filenameRegion = checkFilenameRegionAlignment(document.name, region);
      const filenamePeriod = checkFilenamePeriod(document.name, quarter, year);
      const reasons: string[] = [];
      if (!filenameRegion.passed) {
        reasons.push(
          filenameRegion.detected.length
            ? `File name: shows ${filenameRegion.detected.map(r => `"${r.trim()}"`).join(", ")}, not "${region.trim()}".`
            : `File name: does not show the selected Regional Office "${region.trim()}".`,
        );
      }
      if (filenamePeriod.quarterConflict.length) {
        reasons.push(`File name: shows ${filenamePeriod.quarterConflict.join(", ")}, but the selected quarter is ${quarter}.`);
      }
      if (filenamePeriod.yearConflict.length) {
        reasons.push(`File name: shows ${filenamePeriod.yearConflict.join(", ")}, but the selected year is ${year}.`);
      }
      if (reasons.length) {
        setFilenameMismatch(!filenameRegion.passed);
        rejectFile(reasons);
        return;
      }
    }

    setScan("scanning");
    const controller = new AbortController();
    readController.current = controller;

    let text = "";
    let readError = "";
    let earlyMismatch = null as string[] | null;
    try {
      if (document) {
        text = await extractReportText(document, {
          signal: controller.signal,
          onProgress: message => {
            if (current === generation.current) setReadProgress(message);
          },
          onKeyPages: keyPages => {
            if (current !== generation.current || controller.signal.aborted) return;
            // Strict gate: stop scanning as soon as the first pages state a different region, quarter or year.
            const early = describeMismatches(
              { region, quarter, year },
              {
                region: checkRegionAlignment(keyPages.text, region),
                quarter: checkReportQuarter(keyPages.text, quarter),
                year: checkReportPeriodYear(keyPages.text, year),
              },
            );
            if (early.length) {
              earlyMismatch = early;
              controller.abort();
              return;
            }
            setKeyPagePreview({
              csop: classifyCsopDocument(keyPages.text),
              alignment: checkRegionAlignment(keyPages.text, region),
              pagesRead: keyPages.pagesRead,
              totalPages: keyPages.totalPages,
            });
          },
        });
      }
      if (document && !text.trim()) {
        readError = "No readable text found after extraction and OCR. Upload a clearer document; region alignment cannot pass.";
      }
    } catch {
      readError =
        "Unable to finish reading this file or its OCR. Upload a clearer, unencrypted PDF, valid DOCX, or UTF-8 TXT document; region alignment cannot pass.";
    }

    if (current !== generation.current) return;
    readController.current = null;
    setKeyPagePreview(null);

    if (earlyMismatch) {
      setScan("idle");
      setReadProgress("");
      rejectFile(earlyMismatch);
      return;
    }

    const readable = Boolean(text.trim()) && !readError;
    const csop = classifyCsopDocument(text);
    const alignment = checkRegionAlignment(text, region);
    const quarterCheck = checkReportQuarter(text, quarter);
    const yearCheck = checkReportPeriodYear(text, year);
    const finalMismatch = describeMismatches(
      { region, quarter, year },
      { region: alignment, quarter: quarterCheck, year: yearCheck },
    );
    if (finalMismatch.length) rejectFile(finalMismatch);
    setResult({
       selectionsComplete: csop.isCsop && alignment.passed && selectionsComplete,
       fileName: document?.name ?? null,
       region,
       quarter,
       year,
       csop,
      alignment,
      quarterCheck,
      yearCheck,
      readable,
      readError,
    });
    setScan("done");
  };

  const changeSelection = (setter: (value: string) => void, value: string) => {
    clearReview();
    setter(value);
  };

  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    clearReview();
    setFile(null);
    const invalid = validateReportFile(selected);
    event.target.value = "";
    if (invalid) {
      stopScan();
      setFileError(invalid);
      return;
    }
    setFile(selected);
    void run(selected);
  };

  const allPassed = Boolean(
    result &&
      result.csop.isCsop &&
      result.alignment.passed &&
      result.selectionsComplete &&
      result.readable &&
      result.quarterCheck.status !== "mismatch" &&
      result.yearCheck.status !== "mismatch",
  );
  // Once a draft passes the self-check, email the region that it is now for submission to CPCS.
  // Sent once per check result; the Edge Function only emails the registered Regional Office address.
  React.useEffect(() => {
    if (scan !== "done" || !result || !allPassed || !result.fileName) return;
    if (confirmedResult.current === result) return;
    // A report that does not state its quarter or year is only confirmed after the region ticks the box.
    const periodUnstated = [
      ...(result.quarterCheck.status === "not_stated" ? ["quarter"] : []),
      ...(result.yearCheck.status === "not_stated" ? ["year"] : []),
    ];
    if (periodUnstated.length && !periodConfirmed) {
      setConfirmation({ status: "awaiting_confirmation", missing: periodUnstated });
      return;
    }
    confirmedResult.current = result;
    if (!email.trim()) {
      setConfirmation({
        status: "not_sent",
        message: "No Regional Office email on this session. Click Back, sign in with your Regional Office email, then run the check again.",
      });
      return;
    }
    let cancelled = false;
    setConfirmation({ status: "sending" });
    void (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("notify-selfcheck-passed", {
          body: {
            email,
            region: result.region,
            quarter: result.quarter,
            year: result.year,
            file_name: result.fileName,
            period_unstated: periodUnstated,
            period_confirmed: periodUnstated.length > 0 && periodConfirmed,
          },
        });
        if (cancelled) return;
        if (error) {
          setConfirmation({ status: "not_sent", message: await functionErrorMessage(error) });
        } else if (data?.sent) {
          setConfirmation({
            status: "sent",
            to: String(data.to ?? email),
            subject: String(data.subject ?? "Regional Draft Check passed – for submission to CPCS"),
            text: String(data.text ?? ""),
            checkedAt: String(data.checked_at ?? ""),
            replyTo: String(data.reply_to ?? SUBMISSION_EMAIL),
          });
          setEmailPopupOpen(true);
        } else {
          setConfirmation({ status: "not_sent", message: String(data?.error ?? "Confirmation email was not sent.") });
        }
      } catch (e) {
        if (!cancelled) {
          setConfirmation({ status: "not_sent", message: e instanceof Error ? e.message : "Confirmation email was not sent." });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scan, result, allPassed, email, periodConfirmed]);

  const showJumpButton =
    (scan === "done" && Boolean(result)) ||
    (scan === "scanning" && Boolean(keyPagePreview)) ||
    Boolean(fileError) ||
    filenameMismatch;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={close}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-backdrop/85 backdrop-blur-sm motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          ref={content}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-lg border border-gold/40 bg-panel-solid font-display text-foreground shadow-(--shadow-modal) motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
        >
          <div className="h-1 shrink-0 bg-gold" />

          {step === "gateway" ? (
            <div className="relative overflow-y-auto">
              <CloseDialogButton />
              <div className="grid md:grid-cols-[1.1fr_1fr]">
                <div className="flex flex-col items-center justify-center border-b border-gold/25 px-7 py-9 text-center md:border-b-0 md:border-r md:py-14">
                  <img
                    src={napolcomSeal}
                    alt="NAPOLCOM seal"
                    className="h-20 w-20 rounded-full shadow-(--shadow-gold) md:h-24 md:w-24"
                  />
                  <h2 className="mt-5 text-xl font-extrabold uppercase leading-snug md:text-2xl">
                    National Crime
                    <br />
                    Prevention Program
                    <br />
                    (NCPP)
                  </h2>
                  <p className="mt-4 text-xs italic leading-relaxed text-gold">
                    Strengthening Community-Based Crime Prevention Initiatives
                  </p>
                  <div className="mt-6 h-px w-20 bg-gold" />
                  <p className="mt-4 text-sm font-bold uppercase text-gold">Regional Office Access Gateway</p>
                </div>

                <form onSubmit={proceed} noValidate className="px-6 py-8 md:px-8 md:py-12">
                  <p className="text-xs font-bold uppercase text-gold">Preview access</p>
                  <DialogPrimitive.Title className="mt-3 flex items-start gap-2 pr-5 text-xl font-bold leading-snug">
                    <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-gold" />
                    Regional Office Access Gateway
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Description className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    Please enter your official regional email address to access the Regional Draft Self-Check Tool.
                  </DialogPrimitive.Description>

                  <div className="mt-6">
                    <Label htmlFor="regional-email">Regional Office Email Address</Label>
                    <Input
                      id="regional-email"
                      type="email"
                      maxLength={255}
                      autoComplete="email"
                      placeholder="e.g., region1@napolcom.gov.ph or r1.cpcs@napolcom.gov.ph"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      className={fieldClass}
                    />
                  </div>

                  <div className="mt-4">
                    <Label htmlFor="regional-password">Password</Label>
                    <Input
                      id="regional-password"
                      type="password"
                      maxLength={128}
                      autoComplete="off"
                      placeholder="Demo password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      className={fieldClass}
                    />
                  </div>

                  {error && (
                    <p role="alert" className="mt-3 text-sm text-destructive">
                      {error}
                    </p>
                  )}

                  <Button type="submit" className={`${actionClass} mt-6 w-full`}>
                    Sign In <ArrowRight />
                  </Button>
                  <Button type="button" variant="ghost" className="mt-2 w-full text-muted-foreground" onClick={() => close(false)}>
                    Cancel
                  </Button>
                </form>
              </div>
              <div className="border-t border-gold/20 px-5 py-3 text-center text-[10px] text-muted-foreground">
                Official Access Portal for NAPOLCOM Regional Offices · Preview only
              </div>
            </div>
          ) : (
            <>
              <header className="sticky top-0 z-10 shrink-0 border-b border-gold/20 bg-panel-solid px-5 py-5 pr-16 sm:px-8 sm:pr-16">
                <CloseDialogButton />
                <p className="mb-2 text-xs font-bold uppercase text-gold">Regional report review</p>
                <DialogPrimitive.Title className="flex items-start gap-3 text-lg font-bold leading-snug sm:text-2xl">
                  <ShieldCheck className="mt-1 h-6 w-6 shrink-0 text-gold" />
                  Sub-Panel A: Regional Draft Self-Check
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="sr-only">
                  Local draft checks; final reports require human validation.
                </DialogPrimitive.Description>
              </header>

              <div
                ref={panel}
                tabIndex={-1}
                className="min-h-0 shrink-0 px-5 py-5 outline-hidden motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-right-4 sm:px-8"
              >
                <div className="rounded-md border border-gold/50 bg-gold/15 p-4 text-sm leading-relaxed">
                  <div className="flex items-start gap-3">
                    <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
                    <div>
                      <p className="font-extrabold text-gold">THIS TOOL IS FOR REPORT SELF-CHECK PURPOSES ONLY.</p>
                      <p className="mt-1">No tool records are saved here.</p>
                      <p className="mt-2">
                        <SubmissionEmailNote />
                      </p>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={e => {
                    e.preventDefault();
                    void run();
                  }}
                  className="mt-6"
                >
                  <p className="text-xs font-bold uppercase text-gold">Supports</p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-[1.4fr_1fr_0.6fr]">
                    <LockedSelection
                      id="self-check-region"
                      label="Regional Office"
                      value={region}
                      options={REGIONS}
                      placeholder="Select regional office"
                      onChange={value => changeSelection(setRegion, value)}
                    />
                    <LockedSelection
                      id="self-check-quarter"
                      label="Report Quarter / Year"
                      value={quarter}
                      options={QUARTERS}
                      placeholder="Select quarter"
                      onChange={value => changeSelection(setQuarter, value)}
                    />
                    <LockedSelection
                      id="self-check-year"
                      label="Year"
                      value={year}
                      options={YEARS}
                      placeholder="Select year"
                      onChange={value => changeSelection(setYear, value)}
                    />
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <input
                      ref={upload}
                      type="file"
                      accept=".pdf,.docx,.txt"
                      aria-label="Upload report document"
                      className="sr-only"
                      onChange={chooseFile}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => upload.current?.click()}
                      className={`h-11 border-gold/30 bg-transparent text-foreground ${ghostGoldClass}`}
                    >
                      <FileUp />
                      Upload document
                    </Button>
                    <Button type="submit" disabled={scan === "scanning" || Boolean(fileError)} className={`${actionClass} flex-1`}>
                      <ArrowRight />
                      RUN COMPLETENESS CHECK
                    </Button>
                    {showJumpButton && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={viewResults}
                        className={`h-8 rounded-full border-gold/30 bg-transparent px-3 text-xs md:hidden ${ghostGoldClass}`}
                      >
                        View Results <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>

                  <p className="mt-3 break-all text-xs text-muted-foreground">
                    {file ? file.name : "PDF (max. 10 MB) · DOCX · TXT (max. 20 MB)"}
                  </p>
                </form>

                <section ref={results} className="mt-6 border-t border-gold/20 pt-5" aria-labelledby="results-heading">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id="results-heading" className="text-base font-bold">
                      Self-Check Results
                    </h3>
                    <span className="text-xs font-semibold text-gold">Local checks · not official validation</span>
                  </div>

                  <div
                    role="status"
                    aria-live="polite"
                    aria-busy={scan === "scanning"}
                    className="mt-3 min-h-40 rounded-md border border-gold/20 bg-foreground/5 p-3 sm:p-5"
                  >
                    {fileError && (
                      <p role="alert" className="text-sm font-semibold text-gold">
                        {fileError}
                      </p>
                    )}

                    {filenameMismatch && (
                      <div className="space-y-3 text-sm">
                        <div role="alert" className="rounded-md border border-destructive/60 bg-destructive/15 p-4 font-bold text-destructive">
                          Filename Region Mismatch: The attached file name does not match the selected Regional Office. Please select the corresponding region or attach the correct file.
                        </div>
                        <p className="font-semibold text-glow">Format Integrity Check: PASSED</p>
                        <p className="font-semibold text-gold">Filename Alignment Check: FAILED (Region mismatch between dropdown and file name)</p>
                        <p>Action Required: Select the correct region or upload the matching regional report.</p>
                      </div>
                    )}

                    {scan === "idle" && !fileError && !filenameMismatch && (
                      <div className="flex min-h-28 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                        <FileSearch className="h-8 w-8 text-gold/60" />
                        <p>Awaiting document scan...</p>
                        <p className="text-xs">Select fields and upload a file to run completeness check.</p>
                      </div>
                    )}

                    {scan === "scanning" && (
                      <div className="flex min-h-28 flex-col items-center justify-center gap-3 text-sm text-gold">
                        <LoaderCircle className="h-7 w-7 motion-safe:animate-spin" />
                        <p className="text-center">{readProgress || "Reading document and checking region alignment…"}</p>
                        {keyPagePreview && (
                          <div className="w-full space-y-2 rounded-md border border-gold/25 bg-panel-solid/60 p-4 text-left text-xs">
                            <p className="font-semibold text-gold">
                              Key-page feedback · pages 1–{keyPagePreview.pagesRead} of {keyPagePreview.totalPages}
                            </p>
                            <p className={keyPagePreview.csop.isCsop ? "text-glow" : "text-muted-foreground"}>
                              {keyPagePreview.csop.isCsop
                                ? `CSOP indicators found on key pages: ${keyPagePreview.csop.matchedIndicators.join(", ")}.`
                                : "CSOP indicators not found on key pages yet; checking remaining pages."}
                            </p>
                            <p className={keyPagePreview.alignment.passed ? "text-glow" : "text-muted-foreground"}>
                              {keyPagePreview.alignment.passed
                                ? "Selected region found on key pages; checking remaining pages for conflicts."
                                : "Region match not confirmed on key pages yet; checking remaining pages before any mismatch warning."}
                            </p>
                            <p className="text-muted-foreground">Final results appear after the remaining-page scan.</p>
                          </div>
                        )}
                      </div>
                    )}

                    {scan === "done" && result && (
                      <div className="space-y-4 text-sm">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-semibold ${
                            allPassed ? "border-glow/30 bg-glow/10 text-glow" : "border-gold/30 bg-gold/10 text-gold"
                          }`}
                        >
                          {allPassed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}
                          {allPassed ? "Local checks passed" : "Needs attention"}
                        </span>

                        {result.readable && !result.csop.isCsop ? (
                          <>
                            <div role="alert" className="rounded-md border border-destructive/60 bg-destructive/15 p-4 font-bold text-destructive">
                              The content of the attached report is NOT a CSOP Report. Please upload a valid CSOP Accomplishment Report.
                            </div>
                            <div className="space-y-2 rounded-md border border-gold/25 bg-panel-solid/60 p-4 text-xs">
                              <p className="text-glow">
                                <span className="font-semibold">Format &amp; Integrity Check:</span> PASSED (Valid {fileFormatLabel(result.fileName)} / Readability confirmed)
                              </p>
                              <p className="text-destructive">
                                <span className="font-semibold">Document Content Check:</span> FLAGGED — NOT A CSOP REPORT
                              </p>
                              <p>
                                <span className="font-semibold">Reason:</span> Document lacks required CSOP accomplishment matrix elements and terminology.
                              </p>
                              <p className="font-semibold text-gold">Next Step: &ldquo;Attached the proper CSOP Reports&rdquo;</p>
                            </div>
                            <p className="font-semibold text-gold">
                              Completeness not passed — upload a valid CSOP Accomplishment Report.
                            </p>
                          </>
                        ) : (
                          <>
                            {result.readable && result.csop.isCsop && (
                              <div className="flex items-start gap-3">
                                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-glow" />
                                <div>
                                  <p className="font-semibold text-glow">Document Type: CSOP Report (Verified)</p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    CSOP indicators detected: {result.csop.matchedIndicators.join(", ")}
                                  </p>
                                </div>
                              </div>
                            )}

                            {!result.alignment.passed && (
                              <div role="alert" className="rounded-md border border-gold/50 bg-gold/15 p-4 font-bold text-gold">
                                Attached the proper CSOP Reports
                              </div>
                            )}

                            {result.alignment.passed && (
                              <div className="flex items-start gap-3">
                                {result.selectionsComplete ? (
                                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-glow" />
                                ) : (
                                  <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
                                )}
                                <div>
                                  <p className="font-semibold">
                                    Report details — {result.selectionsComplete ? "complete" : "missing details"}
                                  </p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {result.selectionsComplete
                                      ? `${result.region} · ${result.quarter} / ${result.year}`
                                      : "Select a Regional Office and Report Quarter / Year, then run again."}
                                  </p>
                                </div>
                              </div>
                            )}

                            {(["quarter", "year"] as const).map(kind => {
                              const check = kind === "quarter" ? result.quarterCheck : result.yearCheck;
                              const selected = kind === "quarter" ? result.quarter : result.year;
                              const label = kind === "quarter" ? "Report Quarter" : "Year";
                              return (
                                <div key={kind} className="flex items-start gap-3">
                                  {check.status === "match" ? (
                                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-glow" />
                                  ) : (
                                    <TriangleAlert
                                      className={`mt-0.5 h-5 w-5 shrink-0 ${check.status === "mismatch" ? "text-destructive" : "text-gold"}`}
                                    />
                                  )}
                                  <div>
                                    <p
                                      className={`font-semibold ${
                                        check.status === "match" ? "text-glow" : check.status === "mismatch" ? "text-destructive" : ""
                                      }`}
                                    >
                                      {label} Alignment —{" "}
                                      {check.status === "match"
                                        ? `passed · ${selected}`
                                        : check.status === "mismatch"
                                          ? `MISMATCH · selected ${selected}, file shows ${check.detected.join(", ")}`
                                          : "not stated in the file"}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {check.status === "not_stated"
                                        ? `The report header does not state the ${label.toLowerCase()}; CPCS will confirm it on review.`
                                        : check.evidence}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}

                            <div className="flex items-start gap-3">
                              {result.alignment.passed ? (
                                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-glow" />
                              ) : (
                                <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
                              )}
                              <div className="min-w-0">
                                <p className={`font-semibold ${result.alignment.passed ? "text-glow" : "text-gold"}`}>
                                  {result.alignment.passed
                                    ? "Region Alignment — passed · Region Name Matched"
                                    : "Region Name Mismatch / Not Found in Document"}
                                </p>
                                <p className="mt-2 break-words text-xs">
                                  Selected Dropdown Region: {result.region || "Not selected"}
                                </p>
                                <p className="mt-1 break-words text-xs">
                                  Detected Region in File: {result.alignment.detected.join("; ") || "Mismatched / Not Found"}
                                </p>
                                {!result.alignment.passed && (
                                  <p className="mt-2 text-xs font-semibold text-gold">
                                    Message: Attached the proper CSOP Reports
                                  </p>
                                )}
                                {result.alignment.detected.length > 1 && (
                                  <p className="mt-1 text-xs text-gold">
                                    Multiple regions named; review the conflicting identifiers.
                                  </p>
                                )}
                              </div>
                            </div>

                            {result.alignment.evidence && (
                              <Collapsible open={evidenceOpen} onOpenChange={setEvidenceOpen}>
                                <CollapsibleTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className={`h-auto min-h-8 max-w-full whitespace-normal px-2 text-xs ${ghostGoldClass}`}
                                  >
                                    {result.alignment.passed ? "Matched evidence" : "Extracted file text"}
                                    <ChevronDown
                                      className={`h-4 w-4 shrink-0 motion-safe:transition-transform ${evidenceOpen ? "rotate-180" : ""}`}
                                    />
                                  </Button>
                                </CollapsibleTrigger>
                                <CollapsibleContent className="pt-2">
                                  <p className="break-words text-xs leading-relaxed text-muted-foreground">
                                    {result.alignment.passed ? "Matched evidence" : "File text"}: “{result.alignment.evidence}”
                                  </p>
                                </CollapsibleContent>
                              </Collapsible>
                            )}

                            <div className="flex items-start gap-3">
                              <FileSearch className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
                              <div>
                                <p className="font-semibold">File format &amp; readability</p>
                                <p className="mt-1 break-all text-xs text-muted-foreground">
                                  {result.readError ||
                                    (result.fileName
                                      ? `${result.fileName} — ${result.readable ? "text extracted successfully" : "no readable text"}.`
                                      : "No document selected. Upload a report to check region alignment.")}
                                </p>
                              </div>
                            </div>

                            <p className="font-semibold text-gold">
                              {allPassed
                                ? "Region and file checks passed; full completeness still requires human review."
                                : "Completeness not passed — resolve missing details, region alignment, or file issues."}
                            </p>

                            {result.csop.isCsop && result.alignment.passed && result.selectionsComplete && (
                              <div className="flex items-start gap-3">
                                <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
                                <div>
                                  <p className="font-semibold">Section completion — sample feedback</p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {result.fileName
                                      ? "Sample: activity summary present; beneficiary totals and approving signature require review. This is not an assessment of your document."
                                      : "Narrative, activity totals, beneficiaries, and signatures remain unchecked without a document."}
                                  </p>
                                </div>
                              </div>
                            )}
                          </>
                        )}

                        {confirmation.status !== "idle" && (
                          <div className="border-t border-gold/20 pt-3" role="status" aria-live="polite">
                            <p className="font-semibold text-gold">Confirmation email</p>
                            {confirmation.status === "awaiting_confirmation" && (
                              <div className="mt-2 rounded-md border border-gold/50 bg-gold/10 p-3 text-xs">
                                <p className="flex items-start gap-2 font-semibold text-gold">
                                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    The report does not state its {confirmation.missing.join(" or ")}. Confirm the reporting period
                                    before the confirmation email is sent.
                                  </span>
                                </p>
                                <label className="mt-3 flex cursor-pointer items-start gap-2 text-foreground">
                                  <input
                                    type="checkbox"
                                    checked={periodTick}
                                    onChange={event => setPeriodTick(event.target.checked)}
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-gold"
                                  />
                                  <span>
                                    I confirm this report covers{" "}
                                    <span className="font-semibold">
                                      {result ? `${({ Q1: "1st", Q2: "2nd", Q3: "3rd", Q4: "4th" } as Record<string, string>)[result.quarter] ?? result.quarter} Quarter CY ${result.year}` : ""}
                                    </span>{" "}
                                    for {result?.region.trim()}.
                                  </span>
                                </label>
                                <p className="mt-2 text-muted-foreground">
                                  CPCS will see that the period was confirmed by the region, not read from the report.
                                </p>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={!periodTick}
                                  onClick={() => setPeriodConfirmed(true)}
                                  className={`mt-3 ${actionClass}`}
                                >
                                  Confirm and send
                                </Button>
                              </div>
                            )}
                            {confirmation.status === "sending" && (
                              <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                                <LoaderCircle className="h-3.5 w-3.5 motion-safe:animate-spin" />
                                Sending confirmation to the Regional Office…
                              </p>
                            )}
                            {confirmation.status === "sent" && (
                              <p className="mt-1 flex items-start gap-2 text-xs text-glow">
                                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  Sent to <span className="break-all font-semibold">{confirmation.to}</span>: this draft
                                  went through the regional draft checking and is now for submission to CPCS.
                                </span>
                              </p>
                            )}
                            {confirmation.status === "not_sent" && (
                              <p className="mt-1 flex items-start gap-2 text-xs text-gold">
                                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>Not sent: {confirmation.message}</span>
                              </p>
                            )}
                          </div>
                        )}

                        <div className="border-t border-gold/20 pt-3">
                          <p className="font-semibold text-gold">Official matrix logging</p>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            No entry saved. Submit final reports to{" "}
                            <span className="break-all text-gold">{SUBMISSION_EMAIL}</span> for human validation.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              </div>

              <footer className="sticky bottom-0 z-10 shrink-0 border-t border-gold/20 bg-panel-solid px-5 py-3 sm:px-8">
                <Button
                  variant="ghost"
                  onClick={() => {
                    clearReview();
                    setStep("gateway");
                  }}
                  className="text-muted-foreground"
                >
                  <ArrowLeft />
                  Back
                </Button>
                <Button type="button" variant="ghost" onClick={clearDraft} className={`ml-2 ${ghostGoldClass}`}>
                  <RotateCcw />
                  Clear
                </Button>
                <p className="mt-1 break-words text-xs text-muted-foreground">
                  <SubmissionEmailNote className="font-normal" />
                </p>
              </footer>
            </>
          )}

          {/* Strict mismatch pop-up: the attached file states a different region, quarter or year. */}
          {mismatchNotice && (
            <DialogPrimitive.Root open onOpenChange={next => { if (!next) setMismatchNotice(null); }}>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-backdrop/80 backdrop-blur-sm motion-safe:animate-in motion-safe:fade-in-0" />
                <DialogPrimitive.Content
                  role="alertdialog"
                  aria-describedby="mismatch-message"
                  className="fixed left-1/2 top-1/2 z-[61] flex max-h-[85vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-destructive/60 bg-panel-solid font-display text-foreground shadow-(--shadow-modal) motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95"
                >
                  <div className="h-1 shrink-0 bg-destructive" />
                  <DialogPrimitive.Close asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Close"
                      className={`absolute right-3 top-3 z-10 border border-gold/25 bg-panel-solid ${ghostGoldClass}`}
                    >
                      <X />
                    </Button>
                  </DialogPrimitive.Close>
                  <header className="shrink-0 px-6 pb-3 pt-5 pr-16">
                    <p className="text-xs font-semibold uppercase tracking-wider text-destructive">Scanning stopped</p>
                    <DialogPrimitive.Title className="mt-1 flex items-center gap-2 text-lg font-bold">
                      <TriangleAlert className="h-5 w-5 shrink-0 text-destructive" />
                      Mismatch found in the attached file
                    </DialogPrimitive.Title>
                  </header>
                  <div className="overflow-y-auto px-6 pb-4">
                    <p id="mismatch-message" className="rounded-md border border-destructive/60 bg-destructive/15 p-3 text-sm font-bold text-destructive">
                      {MISMATCH_MESSAGE}
                    </p>
                    {mismatchNotice.fileName && (
                      <p className="mt-3 break-all text-xs text-muted-foreground">File: {mismatchNotice.fileName}</p>
                    )}
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                      {mismatchNotice.reasons.map(reason => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-muted-foreground">
                      Check the Regional Office, Report Quarter and Year selected above, or attach the file for that period.
                    </p>
                  </div>
                  <footer className="flex shrink-0 justify-end gap-2 border-t border-gold/20 px-6 py-3">
                    <DialogPrimitive.Close asChild>
                      <Button type="button" variant="ghost" className={ghostGoldClass}>
                        Close
                      </Button>
                    </DialogPrimitive.Close>
                    <Button
                      type="button"
                      className={actionClass}
                      onClick={() => {
                        setMismatchNotice(null);
                        upload.current?.click();
                      }}
                    >
                      <FileUp />
                      Reupload file
                    </Button>
                  </footer>
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
          )}

          {/* Pop-up shown once all checks are green and the confirmation email went out.
              The X (or "Return to Home") closes the whole self-check and returns to the home page. */}
          {emailPopupOpen && confirmation.status === "sent" && allPassed && (
            <DialogPrimitive.Root open onOpenChange={next => { if (!next) close(false); }}>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-backdrop/80 backdrop-blur-sm motion-safe:animate-in motion-safe:fade-in-0" />
                <DialogPrimitive.Content
                  aria-describedby={undefined}
                  className="fixed left-1/2 top-1/2 z-[61] flex max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-glow/40 bg-panel-solid font-display text-foreground shadow-(--shadow-modal) motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95"
                >
                <div className="h-1 shrink-0 bg-glow" />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close and return to the home page"
                  title="Close and return to the home page"
                  onClick={() => close(false)}
                  className={`absolute right-3 top-3 z-10 border border-gold/25 bg-panel-solid ${ghostGoldClass}`}
                >
                  <X />
                </Button>

                <header className="shrink-0 border-b border-gold/20 px-6 pb-4 pt-5 pr-16">
                  <p className="text-xs font-semibold uppercase tracking-wider text-glow">All checks passed</p>
                  <DialogPrimitive.Title className="mt-1 flex items-center gap-2 text-lg font-bold">
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-glow" />
                    Confirmation email sent to the Regional Office
                  </DialogPrimitive.Title>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Your draft went through the regional draft checking and is now for submission to CPCS.
                  </p>
                </header>

                <div className="overflow-y-auto px-6 py-4">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                    <dt className="text-muted-foreground">To</dt>
                    <dd className="break-all font-semibold">{confirmation.to}</dd>
                    <dt className="text-muted-foreground">Reply-to</dt>
                    <dd className="break-all">{confirmation.replyTo}</dd>
                    <dt className="text-muted-foreground">Subject</dt>
                    <dd className="font-semibold">{confirmation.subject}</dd>
                    {confirmation.checkedAt && (
                      <>
                        <dt className="text-muted-foreground">Sent</dt>
                        <dd>{confirmation.checkedAt}</dd>
                      </>
                    )}
                  </dl>
                  {confirmation.text && (
                    <div className="mt-4 whitespace-pre-wrap rounded-md border border-gold/20 bg-foreground/5 p-4 text-xs leading-relaxed">
                      {confirmation.text}
                    </div>
                  )}
                </div>

                <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-gold/20 px-6 py-3">
                  <p className="text-xs text-muted-foreground">
                    Next: send the final, signed report to{" "}
                    <span className="break-all font-semibold text-gold">{SUBMISSION_EMAIL}</span>.
                  </p>
                  <Button type="button" onClick={() => close(false)} className={actionClass}>
                    Return to Home
                  </Button>
                </footer>
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

