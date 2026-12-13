// Supabase Edge Function: Ask NCPP
//
// Answers ONLY from two sources, never from the AI's general knowledge:
//   1. CSOP materials in the CPCS Google Drive folder (indexed by drive_sync.py) – answered by Gemini,
//      which receives only the passages the asker's region may see, and must cite them.
//   2. The asker's own CSOP reports (Official Matrix + parser tables) – answered straight from the
//      database (REPORT_ANSWER_MODE=database, the default), so report content never leaves Supabase.
//      Besides the parsed figures, every question is also searched in the full text of the region's
//      own reports (report_text_chunks, Postgres full-text search, no AI): matching passages are
//      shown with quarter, page and file name.
//      Set REPORT_ANSWER_MODE=gemini (once the DPO approves) to let Gemini also phrase report answers.
//
// Body: { question: string, region_code?: string }      -> answer
//       { question_id: number, feedback: 1 | -1 }        -> record thumbs up / down
//
// Secrets (supabase secrets set ...): GEMINI_API_KEY, optional GEMINI_MODEL, KB_MIN_SIMILARITY, REPORT_ANSWER_MODE
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const CHAT_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.6-flash";
const EMBED_MODEL = "gemini-embedding-001"; // must match drive_sync.py
const EMBED_DIM = 768;
const MIN_SIMILARITY = Number(Deno.env.get("KB_MIN_SIMILARITY") ?? "0.55");
const REPORT_MODE = (Deno.env.get("REPORT_ANSWER_MODE") ?? "database").toLowerCase();
const NOT_FOUND = "NOT_IN_SOURCES";

const PI_LABELS: Record<number, string> = {
  1: "Active CSOP projects", 2: "Functional CSOP triumvirate", 3: "Regular triumvirate meetings",
  4: "CSOP integrated in POPS plan", 5: "Local issuances supporting CSOP", 6: "LGU budget / resources for CSOP",
  7: "Community consultations and dialogues", 8: "Crime prevention programs and campaigns",
  9: "Stakeholder participation", 10: "Joint LGU–PNP–community initiatives", 11: "Other noteworthy accomplishments",
};
const FOCUS = ["IEC", "Youth", "Anti-drug", "Women/Children", "Barangay"];
const STATUS_LABEL: Record<string, string> = { uploaded: "Uploaded (validated)", for_review: "For review", returned: "Returned" };

/* ------------------------------------------------------------------ intent */
// Report questions are about the region's OWN submissions; materials questions are about guidance.
const RX = {
  mine: /\b(our|my|we|us|ours|natin|namin|aming|ating|kami|tayo)\b/i,
  reportWord: /\b(report|reports|submission|submitted|ulat|q[1-4]|quarter|quarterly)\b/i,
  returned: /\b(return(ed)?|ibinalik|binalik|rejected|disapproved|validator('?s)? (comment|note|remark)|why .*not (accepted|approved|validated))\b/i,
  status: /\b(status|submitted|validated|approved|uploaded|pending|for review|naisumite)\b/i,
  programs: /\b(programs?|projects?|proyekto|initiatives?|activities|accomplishments?)\b/i,
  figures: /\b(how many|ilan|number of|total|count|participants|seminars|figures?)\b/i,
  blank: /\b(blank|not reported|missing|left out|no entry|walang)\b/i,
  indicator: /\b(?:pi|indicator|performance indicator)\s*(?:no\.?\s*)?(\d{1,2})\b/i,
  guidance: /\b(memo|memorandum|circular|guidelines?|policy|policies|manual|presentation|article|clip|video|how (do|to|should|can)|what (is|are|does)|ano ang|paano|bakit kailangan|required|requirements?|according to|define|meaning|procedure|steps?|MC\s?\d)\b/i,
};

function detectIntent(q: string) {
  const kinds: string[] = [];
  const aboutReports = RX.mine.test(q) || RX.reportWord.test(q);
  if (aboutReports) {
    if (RX.returned.test(q)) kinds.push("returned");
    if (RX.blank.test(q)) kinds.push("blank");
    if (RX.indicator.test(q)) kinds.push("indicator");
    if (RX.figures.test(q)) kinds.push("figures");
    // a figures or indicator question names a project; it is not asking for the whole program list
    if ((RX.programs.test(q) || FOCUS.some((f) => q.toLowerCase().includes(f.toLowerCase())))
        && !kinds.includes("figures") && !kinds.includes("indicator")) kinds.push("programs");
    if (RX.status.test(q) && !kinds.includes("returned") && !kinds.includes("indicator")) kinds.push("status");
    if (!kinds.length && RX.reportWord.test(q)) kinds.push("summary");
  }
  const report = kinds.length > 0;
  const materials = !report || RX.guidance.test(q);
  return { report, materials, kinds, intent: report && materials ? "both" : report ? "report" : "materials" };
}

function quarterIn(q: string): string | null {
  const m = q.match(/\bq\s*([1-4])\b/i) ?? q.match(/\b(first|second|third|fourth|1st|2nd|3rd|4th)\s+quarter\b/i);
  if (!m) return null;
  const map: Record<string, string> = { first: "1", second: "2", third: "3", fourth: "4", "1st": "1", "2nd": "2", "3rd": "3", "4th": "4" };
  return `Q${map[m[1].toLowerCase()] ?? m[1]}`;
}

/* ------------------------------------------------------------------ report facts (database, no AI) */
type Item = { kind: string; title: string; lines: string[]; source?: string };

async function reportFacts(admin: any, region: string, question: string, kinds: string[]) {
  const year = Number(question.match(/\b(20\d\d)\b/)?.[1] ?? new Date().getFullYear());
  const quarter = quarterIn(question);
  const { data: reports } = await admin.from("official_reports")
    .select("id, quarter, year, file_name, status, validator_name, validator_comment, uploaded_at, reviewed_at")
    .eq("region_code", region).eq("report_type", "CSOP").eq("year", year).order("uploaded_at", { ascending: false });
  const all = (reports ?? []).map((r: any) => ({ ...r, quarter: String(r.quarter).match(/[1-4]/) ? `Q${String(r.quarter).match(/[1-4]/)![0]}` : r.quarter }));
  const scoped = quarter ? all.filter((r: any) => r.quarter === quarter) : all;
  const latest: Record<string, any> = {};
  for (const r of all) latest[r.quarter] ??= r; // newest first
  const approvedIds = Object.values(latest).filter((r: any) => r.status === "uploaded" && (!quarter || r.quarter === quarter)).map((r: any) => r.id);
  const ids = scoped.map((r: any) => r.id);
  const byId = Object.fromEntries(all.map((r: any) => [r.id, r]));
  const period = quarter ? `${quarter} ${year}` : String(year);
  const items: Item[] = [];

  const need = (k: string) => kinds.includes(k);
  const [exts, progs, accs] = await Promise.all([
    ids.length ? admin.from("idr_extractions").select("upload_id, checks, blank_indicators").in("upload_id", ids) : { data: [] },
    approvedIds.length && (need("programs") || need("summary"))
      ? admin.from("idr_programs").select("upload_id, name, province, focus, focus_tags, implementing_unit, page").in("upload_id", approvedIds)
      : { data: [] },
    approvedIds.length && (need("figures") || need("indicator"))
      ? admin.from("idr_accomplishments").select("upload_id, pi_no, item_no, program_name, implementing_unit, key_figure, location, status, page_start").in("upload_id", approvedIds)
      : { data: [] },
  ]);
  const extBy = Object.fromEntries((exts.data ?? []).map((e: any) => [e.upload_id, e]));

  if (!all.length) {
    items.push({ kind: "none", title: `No CSOP reports for ${region} in ${year}`, lines: ["Nothing has been uploaded to the Official Matrix for this year yet."] });
    return { items, period };
  }

  if (need("returned")) {
    const ret = scoped.filter((r: any) => r.status === "returned");
    if (!ret.length) items.push({ kind: "returned", title: `No returned CSOP reports (${period})`, lines: [] });
    for (const r of ret) {
      const failed = (extBy[r.id]?.checks ?? []).filter((c: any) => c.result !== "PASS").map((c: any) => `Check not passed: ${c.label} (${c.result})`);
      items.push({
        kind: "returned", title: `${r.quarter} ${r.year} report was returned`,
        lines: [`Validator comment: ${r.validator_comment || "No comment recorded."}`, ...failed],
        source: `${r.file_name} · ${r.validator_name ?? "Validator"}${r.reviewed_at ? ` · ${r.reviewed_at.slice(0, 10)}` : ""}`,
      });
    }
  }

  if (need("status") || need("summary")) {
    const qs = quarter ? [quarter] : ["Q1", "Q2", "Q3", "Q4"];
    items.push({
      kind: "status", title: `Submission status (${period})`,
      lines: qs.map((q) => {
        const r = latest[q];
        if (!r) return `${q}: not submitted`;
        const versions = all.filter((x: any) => x.quarter === q).length;
        return `${q}: ${STATUS_LABEL[r.status] ?? r.status}, uploaded ${String(r.uploaded_at).slice(0, 10)}${versions > 1 ? ` (version ${versions})` : ""}`;
      }),
    });
  }

  if (need("programs") || need("summary")) {
    let rows = (progs.data ?? []).map((p: any) => ({ ...p, quarter: byId[p.upload_id]?.quarter }));
    const focus = FOCUS.find((f) => question.toLowerCase().includes(f.toLowerCase()));
    if (focus) rows = rows.filter((p: any) => (p.focus_tags?.length ? p.focus_tags : [p.focus]).includes(focus));
    rows.sort((a: any, b: any) => (a.quarter ?? "").localeCompare(b.quarter ?? "") || a.name.localeCompare(b.name));
    items.push({
      kind: "programs", title: `${rows.length} program${rows.length === 1 ? "" : "s"}${focus ? ` under ${focus}` : ""} in validated reports (${period})`,
      lines: (need("programs") ? rows : rows.slice(0, 5)).map((p: any) =>
        `${p.quarter}: ${p.name} — ${p.province ?? "—"}${p.implementing_unit ? `, ${p.implementing_unit}` : ""} [${(p.focus_tags?.length ? p.focus_tags : [p.focus]).join(", ")}]${p.page ? ` (p. ${p.page})` : ""}`),
    });
  }

  if (need("figures")) {
    const words = question.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
    const stop = new Set(["many", "much", "total", "number", "count", "were", "what", "which", "have", "conducted", "report", "reports", "quarter", "program", "programs", "project"]);
    const keys = words.filter((w) => !stop.has(w));
    let rows = (accs.data ?? []).filter((a: any) => a.key_figure);
    const named = rows.filter((a: any) => keys.some((k) => a.program_name.toLowerCase().includes(k)));
    if (named.length) rows = named;
    items.push({
      kind: "figures", title: `Reported figures (${period})`,
      lines: rows.length
        ? rows.map((a: any) => `${byId[a.upload_id]?.quarter} · PI ${a.pi_no}: ${a.program_name} — ${a.key_figure} (${a.location}${a.page_start ? `, p. ${a.page_start}` : ""})`)
        : ["No figures were stated for this in the validated reports."],
    });
  }

  if (need("indicator")) {
    const pi = Number(question.match(RX.indicator)![1]);
    const rows = (accs.data ?? []).filter((a: any) => a.pi_no === pi)
      .map((a: any) => ({ ...a, quarter: byId[a.upload_id]?.quarter }))
      .sort((a: any, b: any) => (a.quarter ?? "").localeCompare(b.quarter ?? "") || a.item_no - b.item_no);
    items.push({
      kind: "indicator", title: `PI ${pi} · ${PI_LABELS[pi] ?? "Performance indicator"} (${period})`,
      lines: rows.length
        ? rows.map((a: any) => `${a.quarter}: ${a.program_name}${a.implementing_unit ? ` — ${a.implementing_unit}` : ""}, ${a.location}`
            + `${a.key_figure ? `; ${a.key_figure}` : ""}${a.status ? ` (${a.status})` : ""}${a.page_start ? `, p. ${a.page_start}` : ""}`)
        : [`Nothing was reported under PI ${pi} in the validated reports for this period.`],
    });
  }

  if (need("blank")) {
    const lines = Object.values(latest).sort((a: any, b: any) => a.quarter.localeCompare(b.quarter))
      .filter((r: any) => r.status === "uploaded" && (!quarter || r.quarter === quarter))
      .map((r: any) => {
        const b: number[] = extBy[r.id]?.blank_indicators ?? [];
        return `${r.quarter}: ${b.length ? b.map((n) => `PI ${n} (${PI_LABELS[n] ?? ""})`).join(", ") : "no blank indicators"}`;
      });
    items.push({ kind: "blank", title: `Indicators left blank (${period})`, lines: lines.length ? lines : ["No validated reports in this period."] });
  }

  return { items, period };
}

/* ------------------------------------------------------------------ report text search (database, no AI) */
// Words that say nothing about WHAT to find in a report (question words, the region, the report itself).
const SEARCH_STOP = new Set(`a an and are as at be been by can could did do does done for from give had has have held how i in
  is it its list me my name names of on or our ours please provide report reports show tell that the their them there these this
  those to us was we were what when where which who whom whose why will with would you your about any all also kindly
  csop quarter quarterly q1 q2 q3 q4 first second third fourth 1st 2nd 3rd 4th year cy ncr region regional office ro national
  capital submitted submit included include program programs activity activities project projects conducted conduct
  implemented natin namin aming ating ang ng mga sa ano anong sino sinong saan paano ilan ba po
  under during within regarding related concerning made done per each every between than then so if into
  want know need see find many much number total count concern concerns issue issues active actively conducting
  summarize summarise summary details detail overview latest recent current`.split(/\s+/).filter(Boolean));
// A word in the question also searches for the words reports actually use.
const SYNONYMS: Record<string, string[]> = {
  sign: ["prepared", "reviewed", "approved", "noted", "certified"],
  signed: ["prepared", "reviewed", "approved", "noted", "certified"],
  signatory: ["prepared", "reviewed", "approved", "noted", "certified"],
  signatories: ["prepared", "reviewed", "approved", "noted", "certified"],
  signature: ["prepared", "reviewed", "approved", "noted", "certified"],
  pumirma: ["prepared", "reviewed", "approved", "noted", "certified"],
  students: ["student", "learners", "pupils"],
  youth: ["youth", "kabataan", "students"],
  drugs: ["drug", "anti-drug", "illegal"],
  women: ["women", "vawc", "gender"],
  children: ["children", "child", "minors"],
  meeting: ["meeting", "meetings", "pulong"],
  participants: ["participants", "attendees", "attended"],
};

type Concept = { word: string; alts: string[] };

function searchConcepts(question: string, region: string): { concepts: Concept[]; phrases: string[] } {
  const raw = question.toLowerCase().replace(/[’']s\b/g, "").match(/[a-z0-9]+/g) ?? [];
  const keep = raw.map((w) => (w.length > 1 && !SEARCH_STOP.has(w) && w !== region.toLowerCase() && !/^20\d\d$/.test(w) ? w : null));
  const concepts: Concept[] = [];
  for (const w of keep) if (w && !concepts.some((c) => c.word === w)) concepts.push({ word: w, alts: SYNONYMS[w] ?? [] });
  // Neighbouring kept words are also searched as a phrase ("quezon city", "school safety").
  const phrases: string[] = [];
  for (let i = 0; i + 1 < keep.length; i++) if (keep[i] && keep[i + 1]) phrases.push(`${keep[i]} <-> ${keep[i + 1]}`);
  return { concepts: concepts.slice(0, 8), phrases: phrases.slice(0, 4) };
}

// Does the passage mention this concept (or one of its synonyms)? Compares word stems loosely.
function mentions(text: string, c: Concept): boolean {
  const t = text.toLowerCase();
  return [c.word, ...c.alts].some((w) => t.includes(w.length > 5 ? w.slice(0, w.length - 2) : w));
}

async function reportPassages(admin: any, region: string, question: string): Promise<Item[]> {
  const { concepts, phrases } = searchConcepts(question, region);
  if (!concepts.length) return [];
  const terms = [...new Set(concepts.flatMap((c) => [c.word, ...c.alts]))].map((w) => w.replace(/[^a-z0-9]/g, "")).filter(Boolean);
  const tsquery = [...phrases, ...terms].join(" | ");
  const year = question.match(/\b(20\d\d)\b/)?.[1];
  const { data, error } = await admin.rpc("search_report_text", {
    p_region: region, p_query: tsquery, p_year: year ? Number(year) : null, p_quarter: quarterIn(question), p_limit: 12,
  });
  if (error) throw error;
  // Keep passages that match most of what was asked: all key words when there are 1-2, about 60% when more.
  // A word with synonyms ("signed" -> prepared / approved / noted ...) is strong evidence and counts twice.
  const need = concepts.length <= 2 ? concepts.length : Math.ceil(concepts.length * 0.6);
  const scored = (data ?? [])
    .map((r: any) => ({ ...r, hits: concepts.reduce((n, c) => n + (mentions(r.content, c) ? (c.alts.length ? 2 : 1) : 0), 0) }))
    .filter((r: any) => r.hits >= need)
    .sort((a: any, b: any) => b.hits - a.hits || b.rank - a.rank)
    .slice(0, 5);
  return scored.map((r: any) => ({
    kind: "passage",
    title: `${r.quarter} ${r.year} report${r.page ? ` · page ${r.page}` : ""}`,
    lines: [String(r.snippet ?? "").replace(/\s+/g, " ").trim()],
    source: `${r.file_name} · ${STATUS_LABEL[r.status] ?? r.status}`,
  }));
}

/* ------------------------------------------------------------------ Gemini */
async function gemini(path: string, body: unknown) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

async function embedQuestion(q: string): Promise<number[]> {
  const r = await gemini(`${EMBED_MODEL}:embedContent`, {
    model: `models/${EMBED_MODEL}`, content: { parts: [{ text: q }] }, taskType: "RETRIEVAL_QUERY", outputDimensionality: EMBED_DIM,
  });
  const v: number[] = r.embedding.values;
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

const SYSTEM = `You are Ask NCPP, the assistant of the NAPOLCOM Crime Prevention and Coordination Service (CPCS) for the
Community and Service-Oriented Policing (CSOP) program.
Rules:
1. Answer ONLY with information found in the numbered SOURCES. Never use outside or general knowledge, and never guess.
2. End every sentence that states a fact with its source number in brackets, e.g. [1] or [2][3].
3. If the SOURCES do not answer the question, reply with exactly: ${NOT_FOUND}
4. If sources disagree, prefer the most recent one and say so.
5. Reply in the language of the question (English or Filipino). Be concise: at most about 180 words, short paragraphs or bullets.`;

/* ------------------------------------------------------------------ handler */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("PUBLISHABLE_KEY")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });

  try {
    // 1. Who is asking, and which region may they ask about?
    const { data: { user } } = await caller.auth.getUser();
    const email = user?.email?.toLowerCase();
    if (!email) return json({ error: "Please sign in again." }, 401);
    const body = await req.json().catch(() => ({}));

    if (body.feedback !== undefined) {
      const fb = body.feedback === 1 ? 1 : body.feedback === -1 ? -1 : null;
      if (!fb || !body.question_id) return json({ error: "question_id and feedback (1 or -1) are required." }, 400);
      await admin.from("kb_questions").update({ feedback: fb }).eq("id", body.question_id).eq("user_email", email);
      return json({ ok: true });
    }

    const { data: focal } = await admin.from("regional_focal_persons")
      .select("region_code").eq("email", email).eq("active", true).maybeSingle();
    let region: string;
    if (focal) {
      region = focal.region_code; // a Regional Focal Person can only ask about their own region
    } else {
      const { data: isValidator } = await caller.rpc("idr_is_validator");
      if (isValidator !== true) return json({ error: "Your account is not registered for Ask NCPP." }, 403);
      region = String(body.region_code ?? "").toUpperCase();      // CPCS: the region selected in the portal
      if (!/^[A-Z0-9]{2,6}$/.test(region)) return json({ error: "Choose a region first." }, 400);
    }

    const question = String(body.question ?? "").trim().slice(0, 1000);
    if (question.length < 3) return json({ error: "Type a question first." }, 400);
    if (!GEMINI_KEY) return json({ error: "Ask NCPP is not configured yet (GEMINI_API_KEY)." }, 503);

    const intent = detectIntent(question);

    // 2. Their own reports, straight from the database: parsed figures for report-type questions,
    //    plus a full-text search of the region's report text for every question.
    let report = intent.report ? await reportFacts(admin, region, question, intent.kinds) : null;
    const passages = await reportPassages(admin, region, question).catch((e) => {
      console.error("report text search failed", e);
      return [] as Item[];
    });
    if (passages.length) {
      const q = quarterIn(question);
      const y = question.match(/\b(20\d\d)\b/)?.[1];
      report ??= { items: [], period: q && y ? `${q} ${y}` : q ?? y ?? "all submitted reports" };
      // The passages answer the question, so drop parsed-figure items that came back empty.
      report.items = report.items.filter((it) =>
        !(it.kind === "programs" && /^0 programs/.test(it.title)) &&
        !(it.lines.length === 1 && /^(No figures were stated|Nothing was reported)/.test(it.lines[0])));
      report.items.push(...passages);
    }

    // 3. CSOP materials: only passages this region may see, above the similarity threshold.
    let answer: string | null = null;
    let sources: any[] = [];
    let materialsFound = false;
    if (intent.materials) {
      const vec = await embedQuestion(question);
      const { data: matches, error } = await admin.rpc("match_kb_chunks", {
        query_embedding: `[${vec.join(",")}]`, p_region: region, match_count: 8, min_similarity: MIN_SIMILARITY,
      });
      if (error) throw error;
      const passages = (matches ?? []).slice(0, 6);
      if (passages.length) {
        const blocks = passages.map((p: any, i: number) =>
          `[${i + 1}] ${p.doc_type}: ${p.title}${p.reference_no ? ` (${p.reference_no})` : ""}${p.issued_date ? `, ${p.issued_date}` : ""} — ${p.location ?? ""}\n${p.content}`);
        if (REPORT_MODE === "gemini" && report) {
          report.items.forEach((it, j) => blocks.push(`[R${j + 1}] Your report — ${it.title}\n${it.lines.join("\n")}`));
        }
        const out = await gemini(`${CHAT_MODEL}:generateContent`, {
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: `SOURCES:\n\n${blocks.join("\n\n")}\n\nQUESTION (region ${region}): ${question}` }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
        });
        const text = (out.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("").trim();
        if (text && !text.includes(NOT_FOUND)) {
          materialsFound = true;
          answer = text;
          // keep only the sources the answer actually cites (fall back to all retrieved)
          const cited = new Set([...text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
          sources = passages
            .map((p: any, i: number) => ({ n: i + 1, title: p.title, type: p.doc_type, reference_no: p.reference_no,
              issued_date: p.issued_date, location: p.location, link: p.web_link, similarity: Math.round(p.similarity * 100) / 100 }))
            .filter((s: any) => !cited.size || cited.has(s.n));
        }
      }
    }

    const notFound = intent.materials && !materialsFound && !report;
    if (notFound) answer = "I couldn't find this in the CSOP materials shared with your region. Try rephrasing, or contact CPCS.";
    else if (intent.materials && !materialsFound && report) answer = null; // report part still answers

    // 4. Log for audit and feedback.
    const { data: logged } = await admin.from("kb_questions").insert({
      user_email: email, region_code: region, question,
      intent: notFound ? "none" : passages.length && intent.intent === "materials" ? "both" : intent.intent,
      answer, sources, report_facts: report?.items ?? null, model: materialsFound ? CHAT_MODEL : null,
    }).select("id").single();

    return json({
      question_id: logged?.id ?? null, region, intent: intent.intent,
      answer, not_found: notFound, sources,
      report: report ? { period: report.period, items: report.items, mode: REPORT_MODE } : null,
    });
  } catch (err) {
    console.error(err);
    return json({ error: "Ask NCPP could not answer right now. Please try again." }, 500);
  }
});
