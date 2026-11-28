import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { z } from "zod";
import { ArrowLeft, ArrowRight, CheckCircle2, FileSearch, FileUp, LoaderCircle, ShieldCheck, TriangleAlert, X } from "lucide-react";
import seal from "@/assets/npc_seal.png.asset.json";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const emailSchema = z.string().trim().min(1, "Regional Office Email Address is required.").max(255).pipe(z.email("Enter a valid email address."));
const passwordSchema = z.string().min(1, "Enter a demo password to continue.").max(128);
const REGIONS = ["National Capital Region (NCR)", "Cordillera Administrative Region (CAR)", "Region I – Ilocos", "Region II – Cagayan Valley", "Region III – Central Luzon", "Region IV-A – CALABARZON", "Region IV-B – MIMAROPA", "Region V – Bicol", "Region VI – Western Visayas", "Region VII – Central Visayas", "Region VIII – Eastern Visayas", "Region IX – Zamboanga Peninsula", "Region X – Northern Mindanao", "Region XI – Davao", "Region XII – SOCCSKSARGEN", "Region XIII – Caraga", "BARMM"];
const selectionSchema = z.object({ region: z.enum(REGIONS), quarter: z.enum(["Q1", "Q2", "Q3", "Q4"]), year: z.enum(["2025", "2026", "2027", "2028"]) });
const fileSchema = z.object({ name: z.string().max(255).regex(/\.(pdf|docx|txt)$/i, "Choose a PDF, DOCX, or TXT document."), size: z.number().positive("The document is empty.").max(20 * 1024 * 1024, "Choose a document smaller than 20 MB.") });
type ScanResult = { selectionsComplete: boolean; fileName: string | null; quarter: string; year: string; region: string };
const fieldClass = "mt-2 h-11 w-full rounded-md border border-gold/25 bg-panel-solid px-3 text-sm text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold/50";
const actionClass = "h-auto min-h-11 whitespace-normal bg-(image:--gradient-cta) px-5 py-3 font-bold text-glow-foreground shadow-(--shadow-cta) hover:brightness-110";

export function RegionalAccessModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [step, setStep] = React.useState<"gateway" | "selfcheck">("gateway");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");
  const [region, setRegion] = React.useState("");
  const [quarter, setQuarter] = React.useState("");
  const [year, setYear] = React.useState("2026");
  const [file, setFile] = React.useState<File | null>(null);
  const [fileError, setFileError] = React.useState("");
  const [scan, setScan] = React.useState<"idle" | "scanning" | "done">("idle");
  const [result, setResult] = React.useState<ScanResult | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  const upload = React.useRef<HTMLInputElement>(null);
  const stopScan = React.useCallback(() => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; }, []);
  React.useEffect(() => () => stopScan(), [stopScan]);
  React.useEffect(() => { if (step === "selfcheck") panel.current?.focus(); }, [step]);
  const reset = React.useCallback(() => {
    stopScan(); setStep("gateway"); setEmail(""); setPassword(""); setError(""); setRegion(""); setQuarter(""); setYear("2026"); setFile(null); setFileError(""); setScan("idle"); setResult(null);
  }, [stopScan]);
  React.useEffect(() => { if (!open) reset(); }, [open, reset]);
  const close = (next: boolean) => { if (!next) reset(); onOpenChange(next); };
  const proceed = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Enter a valid email address."); return; }
    const demoPassword = passwordSchema.safeParse(password);
    if (!demoPassword.success) { setError(demoPassword.error.issues[0]?.message ?? "Enter a demo password."); return; }
    // Presentation-only gateway: never send, persist, or claim to authenticate credentials.
    setEmail(parsed.data); setPassword(""); setError(""); setStep("selfcheck");
  };
  const run = (document: File | null = file) => {
    stopScan();
    const selectionsComplete = selectionSchema.safeParse({ region, quarter, year }).success;
    setResult(null); setScan("scanning");
    timer.current = setTimeout(() => {
      setResult({ selectionsComplete, fileName: document?.name ?? null, region, quarter, year });
      setScan("done"); timer.current = null;
    }, 1000);
  };
  const changeSelection = (setter: (value: string) => void, value: string) => { stopScan(); setter(value); setResult(null); setScan("idle"); };
  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    const parsed = fileSchema.safeParse({ name: selected.name, size: selected.size });
    if (!parsed.success) { stopScan(); setFile(null); setResult(null); setScan("idle"); setFileError(parsed.error.issues[0]?.message ?? "Choose a supported document."); event.target.value = ""; return; }
    setFileError(""); setFile(selected); run(selected);
  };

  return <DialogPrimitive.Root open={open} onOpenChange={close}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-backdrop/85 backdrop-blur-sm motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92dvh] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-gold/40 bg-panel-solid font-display text-foreground shadow-(--shadow-modal) motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95">
        <div className="h-1 shrink-0 bg-gold" />
        <DialogPrimitive.Close asChild><Button variant="ghost" size="icon" aria-label="Close" className="absolute right-3 top-3 z-20 border border-gold/25 bg-panel-solid text-gold hover:bg-gold/15"><X /></Button></DialogPrimitive.Close>
        {step === "gateway" ? <div className="overflow-y-auto">
          <div className="grid md:grid-cols-[1.1fr_1fr]">
            <div className="relative flex flex-col items-center justify-center border-b border-gold/25 px-7 py-9 text-center md:border-b-0 md:border-r md:py-14">
              <img src={seal.url} alt="NAPOLCOM seal" className="h-20 w-20 rounded-full shadow-(--shadow-gold) md:h-24 md:w-24" />
              <h2 className="mt-5 text-xl font-extrabold uppercase leading-snug md:text-2xl">National Crime<br />Prevention Program<br />(NCPP)</h2>
              <p className="mt-4 text-xs italic leading-relaxed text-gold">Strengthening Community-Based Crime Prevention Initiatives</p>
              <div className="mt-6 h-px w-20 bg-gold" />
              <p className="mt-4 text-sm font-bold uppercase text-gold">Regional Office Access Gateway</p>
            </div>
            <form onSubmit={proceed} noValidate className="px-6 py-8 md:px-8 md:py-12">
              <p className="text-xs font-bold uppercase text-gold">Preview access</p>
              <DialogPrimitive.Title className="mt-3 flex items-start gap-2 pr-5 text-xl font-bold leading-snug"><ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-gold" />Regional Office Access Gateway</DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-3 text-xs leading-relaxed text-muted-foreground">Please enter your official regional email address to access the Regional Draft Self-Check Tool.</DialogPrimitive.Description>
              <div className="mt-6"><Label htmlFor="regional-email">Regional Office Email Address</Label><Input id="regional-email" type="email" maxLength={255} autoComplete="email" placeholder="e.g., region1@napolcom.gov.ph or r1.cpcs@napolcom.gov.ph" value={email} onChange={e => setEmail(e.target.value)} className={fieldClass} /></div>
              <div className="mt-4"><Label htmlFor="regional-password">Password</Label><Input id="regional-password" type="password" maxLength={128} autoComplete="off" placeholder="Demo password" value={password} onChange={e => setPassword(e.target.value)} className={fieldClass} /></div>
              {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
              <Button type="submit" className={`${actionClass} mt-6 w-full`}>Sign In <ArrowRight /></Button>
              <Button type="button" variant="ghost" className="mt-2 w-full text-muted-foreground" onClick={() => close(false)}>Cancel</Button>
            </form>
          </div>
          <div className="border-t border-gold/20 px-5 py-3 text-center text-[10px] text-muted-foreground">Official Access Portal for NAPOLCOM Regional Offices · Preview only</div>
        </div> : <>
          <header className="shrink-0 border-b border-gold/20 px-5 py-5 pr-16 sm:px-8 sm:pr-16">
            <p className="mb-2 text-xs font-bold uppercase text-gold">Regional report review</p>
            <DialogPrimitive.Title className="flex items-start gap-3 text-lg font-bold leading-snug sm:text-2xl"><ShieldCheck className="mt-1 h-6 w-6 shrink-0 text-gold" />Sub-Panel A: Regional Draft Self-Check</DialogPrimitive.Title>
            <DialogPrimitive.Description className="mt-2 break-all text-xs text-muted-foreground">{email}</DialogPrimitive.Description>
          </header>
          <div ref={panel} tabIndex={-1} className="overflow-y-auto px-5 py-5 outline-hidden motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-right-4 sm:px-8">
            <div className="rounded-md border border-gold/50 bg-gold/15 p-4 text-sm leading-relaxed">
              <div className="flex items-start gap-3"><TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold" /><div><p className="font-extrabold text-gold">THIS TOOL IS FOR REPORT SELF-CHECK PURPOSES ONLY.</p><p className="mt-1">No tool records are saved here.</p><p className="mt-2">Final reports must be forwarded and submitted to <span className="break-all font-semibold text-gold">cppd.cpcs@napolcom.gov.ph</span>.</p></div></div>
            </div>
            <form onSubmit={e => { e.preventDefault(); run(); }} className="mt-6">
              <p className="text-xs font-bold uppercase text-gold">Supports</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-[1.4fr_1fr_0.6fr]">
                <div><Label htmlFor="self-check-region">Regional Office</Label><select id="self-check-region" value={region} onChange={e => changeSelection(setRegion, e.target.value)} className={fieldClass}><option value="">Select regional office</option>{REGIONS.map(r => <option key={r}>{r}</option>)}</select></div>
                <div><Label htmlFor="self-check-quarter">Report Quarter / Year</Label><select id="self-check-quarter" value={quarter} onChange={e => changeSelection(setQuarter, e.target.value)} className={fieldClass}><option value="">Select quarter</option>{["Q1", "Q2", "Q3", "Q4"].map(q => <option key={q}>{q}</option>)}</select></div>
                <div><Label htmlFor="self-check-year">Year</Label><select id="self-check-year" value={year} onChange={e => changeSelection(setYear, e.target.value)} className={fieldClass}>{["2025", "2026", "2027", "2028"].map(y => <option key={y}>{y}</option>)}</select></div>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <input ref={upload} type="file" accept=".pdf,.docx,.txt" aria-label="Upload report document" className="sr-only" onChange={chooseFile} disabled={scan === "scanning"} />
                <Button type="button" variant="outline" disabled={scan === "scanning"} onClick={() => upload.current?.click()} className="h-11 border-gold/30 bg-transparent text-foreground hover:bg-gold/10 hover:text-gold"><FileUp />Upload document</Button>
                <Button type="submit" disabled={scan === "scanning"} className={`${actionClass} flex-1`}><ArrowRight />RUN COMPLETENESS CHECK</Button>
              </div>
              <p className="mt-3 break-all text-xs text-muted-foreground">{file ? file.name : "PDF · DOCX · TXT"}</p>
              {fileError && <p role="alert" className="mt-2 text-sm text-destructive">{fileError}</p>}
            </form>
            <section className="mt-6 border-t border-gold/20 pt-5" aria-labelledby="results-heading">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 id="results-heading" className="text-base font-bold">Self-Check Results</h3><span className="text-xs font-semibold text-gold">Simulated scan</span></div>
              <div role="status" aria-live="polite" aria-busy={scan === "scanning"} className="mt-3 min-h-40 rounded-md border border-gold/20 bg-foreground/5 p-5">
                {scan === "idle" && <div className="flex min-h-28 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground"><FileSearch className="h-8 w-8 text-gold/60" /><p>Awaiting document scan...</p><p className="text-xs">Click ‘RUN COMPLETENESS CHECK’ to start validation.</p></div>}
                {scan === "scanning" && <div className="flex min-h-28 flex-col items-center justify-center gap-3 text-sm text-gold"><LoaderCircle className="h-7 w-7 motion-safe:animate-spin" /><p>Scanning report completeness…</p></div>}
                {scan === "done" && result && <div className="space-y-4 text-sm">
                  <div className="flex items-start gap-3">{result.selectionsComplete ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-glow" /> : <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold" />}<div><p className="font-semibold">Report details — {result.selectionsComplete ? "complete" : "missing details"}</p><p className="mt-1 text-xs text-muted-foreground">{result.selectionsComplete ? `${result.region} · ${result.quarter} / ${result.year}` : "Select a Regional Office and Report Quarter / Year, then run again."}</p></div></div>
                  <div className="flex items-start gap-3"><FileSearch className="mt-0.5 h-5 w-5 shrink-0 text-gold" /><div><p className="font-semibold">File format & readability</p><p className="mt-1 break-all text-xs text-muted-foreground">{result.fileName ? `${result.fileName} — supported extension; content readability has not been verified.` : "No document selected. Upload a report to include it in the preview."}</p></div></div>
                  <div className="flex items-start gap-3"><TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-gold" /><div><p className="font-semibold">Section completion — sample feedback</p><p className="mt-1 text-xs text-muted-foreground">{result.fileName ? "Sample: activity summary present; beneficiary totals and approving signature require review. This is not an assessment of your document." : "Narrative, activity totals, beneficiaries, and signatures remain unchecked without a document."}</p></div></div>
                  <div className="border-t border-gold/20 pt-3"><p className="font-semibold text-gold">Official matrix logging</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">No entry was created. Final records require human validation and submission to cppd.cpcs@napolcom.gov.ph.</p></div>
                </div>}
              </div>
            </section>
          </div>
          <footer className="shrink-0 border-t border-gold/20 px-5 py-3 sm:px-8"><Button variant="ghost" onClick={() => { stopScan(); setScan("idle"); setResult(null); setStep("gateway"); }} className="text-muted-foreground"><ArrowLeft />Back</Button></footer>
        </>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}
