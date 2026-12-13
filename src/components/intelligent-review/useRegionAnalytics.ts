// @ts-nocheck
// useRegionAnalytics.ts
// Data layer for the Intelligent Data Review tabs (Analytics + Executive Review). CSOP only.
//
// Reads the Official Matrix table and the tables worker.py fills from it (see schema.sql):
//   official_reports          id, region_code, report_type, year, quarter, file_name, uploaded_at,
//                             status ('for_review'|'uploaded'|'returned'), validator_name,
//                             validator_comment, reviewed_at   <- review status comes from here
//   idr_extractions           upload_id (= official_reports.id), checks (jsonb), focus_mentions, error
//   idr_programs              upload_id, name, province, focus, page
//   idr_crime_outcomes        upload_id, office, metric, value_num, value_text, before_num, after_num, page
//   idr_community_outcomes    upload_id, measure, value, needs_check
//   idr_accomplishments       upload_id, pi_no, pi_label, item_no, program_name, implementing_unit,
//                             location, lgu, key_figure, status, focus_tags, ...  (Section II entries)
// RLS (idr_can_read) already limits a regional user to their own region_code.
//
// Optional national benchmark: a view that exposes totals only, e.g.
//   create view idr_national_review_days as
//     select year, quarter, percentile_cont(0.5) within group (order by
//       extract(epoch from (u.reviewed_at - u.uploaded_at))/86400)::int as median_days
//     from official_reports u
//     where u.report_type = 'CSOP' and u.reviewed_at is not null group by year, quarter;
// If the view is missing, the national line is simply not drawn.

import { useEffect, useMemo, useState } from "react";

export const REPORT_TYPE = "CSOP";
export const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];

// Focus areas the parser tags programs with (same labels as FOCUS_KEYWORDS in extract.py).
// Always shown in "Programs by focus area", even when a focus has 0 programs (Unclassified too, listed last).
export const FOCUS_AREAS = ["IEC", "Youth", "Anti-drug", "Women/Children", "Barangay"];
export const UNCLASSIFIED = "Unclassified";

// Map a stored focus value onto one of FOCUS_AREAS (tolerates case/spacing differences).
export function normFocus(f) {
  const k = String(f ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (!k || k === "unclassified" || k === "unspecified") return UNCLASSIFIED;
  if (k === "iec") return "IEC";
  if (k === "youth") return "Youth";
  if (k === "antidrug" || k === "antidrugs") return "Anti-drug";
  if (k === "womenchildren" || k === "womenandchildren") return "Women/Children";
  if (k === "barangay") return "Barangay";
  return String(f).trim(); // unknown label from the parser: keep it as its own row
}

const TABLES = {
  uploads: "official_reports",
  extractions: "idr_extractions",
  programs: "idr_programs",
  crime: "idr_crime_outcomes",
  community: "idr_community_outcomes",
  accomplishments: "idr_accomplishments",
  benchmark: "idr_national_review_days",
};

// review_status in the database -> label shown in the UI
export const STATUS_LABEL = {
  approved: "Uploaded", // matrix status "uploaded" = validated
  for_review: "For review",
  returned: "Returned",
  processing: "Processing",
  error: "Parse error",
};

// Short labels for the 11 standard CSOP performance indicators (same as PI_LABELS in accomplishments.py)
export const PI_LABELS = {
  1: "Active CSOP projects",
  2: "Functional CSOP triumvirate",
  3: "Regular triumvirate meetings",
  4: "CSOP integrated in POPS plan",
  5: "Local issuances supporting CSOP",
  6: "LGU budget / resources for CSOP",
  7: "Community consultations and dialogues",
  8: "Crime prevention programs and campaigns",
  9: "Stakeholder participation",
  10: "Joint LGU–PNP–community initiatives",
  11: "Other noteworthy accomplishments",
};

// "clean-up, repainting, and beautification activities" -> "activities"; "seminar" -> "seminars"
const SINGULAR_TO_PLURAL = { activity: "activities", beneficiary: "beneficiaries", assembly: "assemblies" };
function figureUnit(label) {
  const w = String(label || "").toLowerCase().trim().split(/\s+/).pop() || "";
  if (SINGULAR_TO_PLURAL[w]) return SINGULAR_TO_PLURAL[w];
  return /(s|personnel|families)$/.test(w) ? w : `${w}s`;
}

// Units that count things that exist (the same 4 stations every quarter), not things done in the quarter:
// across quarters they take the highest quarter's value instead of the sum.
const COVERAGE_UNITS = new Set(["stations", "barangays", "schools", "groups", "organizations", "partners",
  "members", "personnel", "volunteers"]);

// One row per performance indicator across the approved quarters in scope.
// Figures are added only within the same unit. Running totals ("as of the 3rd quarter, a total of 113 ...")
// count once: the latest quarter's figure for that program, not the sum of every quarter.
function summariseIndicators(accs, quartersInScope) {
  if (!accs.length) return [];
  const byPi = {};
  accs.forEach((a) => (byPi[a.pi_no] ??= []).push(a));
  return Object.keys(PI_LABELS).map(Number).map((pi) => {
    const rows = byPi[pi] || [];
    const entriesByQuarter = Object.fromEntries(quartersInScope.map((q) => [q, rows.filter((r) => r.quarter === q).length]));
    const areas = [...new Set(rows.map((r) => r.location).filter(Boolean))]
      .sort((x, y) => (x === "Region-wide") - (y === "Region-wide") || x.localeCompare(y));

    const sums = {};                // unit -> total of per-quarter figures
    const coverage = {};            // unit -> { quarter -> value } (counts of things that exist)
    const running = {};             // unit|program -> { quarter, value } (keep the latest quarter)
    rows.forEach((r) => {
      const cumulative = /\bas of\b/i.test(r.accomplishment || "");
      const seen = new Set();       // one figure per unit per entry
      (r.figures || []).forEach((f) => {
        const unit = figureUnit(f.label);
        if (seen.has(unit)) return;
        seen.add(unit);
        if (COVERAGE_UNITS.has(unit)) {
          const byQ = (coverage[unit] ??= {});
          byQ[r.quarter || ""] = (byQ[r.quarter || ""] || 0) + Number(f.value || 0);
        } else if (cumulative) {
          const k = `${unit}|${(r.program_name || "").toLowerCase()}`;
          if (!running[k] || (r.quarter || "") > running[k].quarter) running[k] = { unit, quarter: r.quarter || "", value: f.value };
        } else {
          sums[unit] = (sums[unit] || 0) + Number(f.value || 0);
        }
      });
    });
    Object.values(running).forEach(({ unit, value }) => (sums[unit] = (sums[unit] || 0) + Number(value || 0)));
    Object.entries(coverage).forEach(([unit, byQ]) => (sums[unit] = (sums[unit] || 0) + Math.max(...Object.values(byQ))));
    const figures = Object.entries(sums).sort((x, y) => y[1] - x[1]).map(([unit, total]) => ({ unit, total }));

    const latestQ = rows.reduce((m, r) => (r.quarter > m ? r.quarter : m), "");
    const latestStatus = [...new Set(rows.filter((r) => r.quarter === latestQ).map((r) => r.status).filter(Boolean))];
    return {
      pi_no: pi,
      pi_label: rows[0]?.pi_label || PI_LABELS[pi],
      entries: rows.length,
      entriesByQuarter,
      areas,
      figures,
      hasRunningTotal: Object.keys(running).length > 0,
      latestStatus,
      latestQuarter: latestQ || null,
      reported: rows.length > 0,
    };
  });
}

// Normalise "Q2-2026", "q2", "2" -> "Q2" (same rule as extract.normalize_quarter)
export function normQuarter(q) {
  const m = String(q ?? "").match(/[1-4]/);
  return m ? `Q${m[0]}` : null;
}

const daysBetween = (a, b) =>
  a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 86400000)) : null;

const median = (arr) => {
  const v = arr.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
};

const isCsop = (checks) => {
  const c = (checks || []).find((x) => /report type is csop/i.test(x.label || ""));
  return !c || c.result !== "FAIL"; // keep when not yet checked; drop when the check failed
};

/* ---------------------------------------------------------------- fetch */

async function fetchFromSupabase(supabase, regionCode, year) {
  const scope = (q) => q.eq("region_code", regionCode).eq("year", year);
  const [ups, exts, progs, crime, comm, bench, accs] = await Promise.all([
    scope(supabase.from(TABLES.uploads)
      .select("id, region_code, report_type, year, quarter, file_name, uploaded_at, status, validator_name, validator_comment, reviewed_at")
      .eq("report_type", REPORT_TYPE)),
    scope(supabase.from(TABLES.extractions).select("*")),
    scope(supabase.from(TABLES.programs).select("*")),
    scope(supabase.from(TABLES.crime).select("upload_id, office, metric, value_num, value_text, before_num, after_num, page")),
    scope(supabase.from(TABLES.community).select("upload_id, measure, value, needs_check")),
    supabase.from(TABLES.benchmark).select("*").eq("year", year),
    scope(supabase.from(TABLES.accomplishments).select("*")),
  ]);
  for (const r of [ups, exts, progs, crime, comm]) if (r.error) throw r.error;
  return {
    uploads: ups.data ?? [],
    extractions: exts.data ?? [],
    programs: progs.data ?? [],
    crime: crime.data ?? [],
    community: comm.data ?? [],
    benchmark: bench.error ? [] : bench.data ?? [],
    // table is optional until migration_accomplishments.sql has been run
    accomplishments: accs.error ? [] : accs.data ?? [],
  };
}

/* ----------------------------------------------------------------- mock */
// Used when no Supabase client is passed (preview / local dev).
// Q3 mirrors what extract.py reads from sample_CSOP_R2_Q3_2026.pdf; the other quarters are invented.

function mockData(regionCode, year) {
  const d = (m, day) => new Date(year, m, day).toISOString();
  const pass = (q) => [
    { label: "Report type is CSOP", result: "PASS" },
    { label: "Region matches the upload's region", result: "PASS" },
    { label: `Year in document = CY ${year}`, result: "PASS" },
    { label: `Quarter in document = ${q}`, result: "PASS" },
  ];
  const uploads = [
    { id: "u1", quarter: "Q1", file_name: `CSOP_${regionCode}_Q1_${year}.pdf`, created_at: d(3, 8) },
    { id: "u2", quarter: "Q2", file_name: `CSOP_${regionCode}_Q2_${year}.pdf`, created_at: d(6, 10) },
    { id: "u3", quarter: "Q2", file_name: `CSOP_${regionCode}_Q2_${year}_v2.pdf`, created_at: d(6, 24) },
    { id: "u4", quarter: "Q3", file_name: `sample_CSOP_${regionCode}_Q3_${year}.pdf`, created_at: d(9, 12) },
    { id: "u5", quarter: "Q4", file_name: `CSOP_${regionCode}_Q4_${year}.pdf`, created_at: d(11, 8) },
  ].map((u) => ({ ...u, region_code: regionCode, year }));
  const ext = (upload_id, q, review_status, reviewed, v, c, checks) => ({
    upload_id, region_code: regionCode, year, quarter: q, review_status,
    validator_name: v, validator_comment: c, reviewed_at: reviewed,
    extracted_at: uploads.find((u) => u.id === upload_id).created_at,
    checks: checks || pass(q), error: null,
  });
  const extractions = [
    ext("u1", "Q1", "approved", d(3, 13), "J. Dela Cruz", "Complete. Annexes and endorsement attached."),
    ext("u2", "Q2", "returned", d(6, 16), "M. Santos", "Quarter on the cover page does not match Q2. Please correct and resubmit.",
      [...pass("Q2").slice(0, 3), { label: "Quarter in document = Q2", result: "CHECK" }]),
    ext("u3", "Q2", "approved", d(6, 28), "M. Santos", "Resubmission accepted."),
    ext("u4", "Q3", "approved", d(9, 19), "R. Villanueva", "Validated. Good documentation of road-safety and school programs."),
    ext("u5", "Q4", "for_review", null, null, null),
  ];
  const P = (upload_id, name, province, focus) => ({ upload_id, name, province, focus, page: 1 });
  const programs = [
    P("u1", "Project BIDA Barangay", "Cagayan", "Anti-drug"),
    P("u1", "Oplan Ligtas Eskwela", "Isabela", "Youth"),
    P("u1", "Project Bantay Purok", "Quirino", "Barangay"),
    P("u1", "Project Paalala sa Kalsada", "Nueva Vizcaya", "IEC"),
    P("u3", "Project C.H.A.R.M.E.D.", "Quirino", "Women/Children"),
    P("u3", "Project KINANG", "Nueva Vizcaya", "Youth"),
    P("u3", "Oplan Tanod Patrol", "Isabela", "Barangay"),
    P("u3", "Project BIDA Eskwela", "Cagayan", "Anti-drug"),
    P("u3", "Project KALSADA (KALigtasan Sa Daan)", "Cagayan", "IEC"),
    // Q3 = actual output of extract.py on the sample CSOP
    P("u4", "Project KALSADA (KALigtasan Sa Daan)", "Cagayan", "IEC"),
    P("u4", "Project Paalala sa Kalsada & CARE", "Isabela", "IEC"),
    P("u4", "Project KINANG", "Nueva Vizcaya", "Youth"),
    P("u4", "Project C.H.A.R.M.E.D.", "Quirino", "Women/Children"),
    P("u4", "Project PAALALA / Project Paalala PO", "Batanes", "Barangay"),
    P("u5", "Project KALSADA (KALigtasan Sa Daan)", "Cagayan", "IEC"),
    P("u5", "Project KINANG", "Nueva Vizcaya", "Youth"),
  ];
  const C = (upload_id, office, metric, value_num, value_text) =>
    ({ upload_id, office, metric, value_num, value_text, before_num: null, after_num: null, page: 1 });
  const crime = [
    C("u1", "Tuguegarao CPS", "Reported overall crime reduction", 12, "12%"),
    C("u3", "Ilagan CPS", "Reported overall crime reduction", 15, "15%"),
    C("u3", "Basco MPS", "Reported zero-crime record", 0, "0"),
    C("u4", "Basco MPS", "Reported overall crime reduction", 20, "20%"),
    C("u4", "Mahatao MPS", "Reported index and non-index crimes", 0, "0"),
    C("u4", "Uyugan MPS", "Reported zero-crime record", 0, "0"),
  ];
  const M = (upload_id, measure, value, needs_check = false) => ({ upload_id, measure, value, needs_check });
  const community = [
    M("u1", "Prevention campaigns", 164), M("u1", "Partner groups", 140), M("u1", "Coordination meetings", 88),
    M("u3", "Prevention campaigns", 188), M("u3", "Partner groups", 152), M("u3", "Coordination meetings", 97, true),
    // Q3 = actual output of extract.py on the sample CSOP
    M("u4", "Prevention campaigns", 210), M("u4", "Partner groups", 175), M("u4", "Functional triumvirates", 105),
    M("u4", "Coordination meetings", 105), M("u4", "Integrated POPS plans", 78), M("u4", "Local issuances", 38),
    M("u4", "Joint initiatives", 27),
  ];
  const benchmark = QUARTERS.map((q, i) => ({ year, quarter: q, median_days: [8, 7, 7, 6][i] }));
  // Section II entries for Q3, shaped like accomplishments.py output
  const A = (pi_no, pi_label, item_no, program_name, implementing_unit, location, key_figure, status, focus_tags) =>
    ({ upload_id: "u4", pi_no, pi_label, item_no, program_name, implementing_unit, location, key_figure, status,
       focus_tags, accomplishment: `${program_name}. ${implementing_unit || ""}`.trim(), page_start: 1 });
  const accomplishments = [
    A(1, "Active CSOP projects", 1, "Project KALSADA (KALigtasan Sa Daan)", "Tuguegarao CPS", "Cagayan", "48 road-safety lectures", "Sustained", ["IEC"]),
    A(1, "Active CSOP projects", 2, "Project KINANG", "Bayombong MPS", "Nueva Vizcaya", "1,250 students", "Sustained", ["Youth"]),
    A(2, "Functional CSOP triumvirate", 1, "Triumvirate meetings with LGU and barangays", "Ilagan CPS", "Isabela", null, "Sustained", ["Barangay"]),
    A(5, "Local issuances supporting CSOP", 1, "Municipal ordinance on curfew for minors", "Quirino PPO", "Quirino", "1 ordinance", "Completed", ["Women/Children", "Youth"]),
    A(10, "Joint LGU–PNP–community initiatives", 1, "Project BIDA Barangay", "Basco MPS", "Batanes", "12 barangays", "Ongoing", ["Anti-drug", "Barangay"]),
  ];
  programs.forEach((p) => (p.focus_tags = [p.focus]));
  return { uploads, extractions, programs, crime, community, benchmark, accomplishments };
}

/* ----------------------------------------------------------------- hook */

export function useRegionAnalytics({ supabase, regionCode, year, quarter = "All" }) {
  const [raw, setRaw] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  // Bumped every few seconds while a report is still being read, to refresh without a spinner.
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let alive = true;
    const silent = refreshTick > 0;
    if (!silent) setLoading(true);
    setError(null);
    const p = supabase ? fetchFromSupabase(supabase, regionCode, year) : Promise.resolve(mockData(regionCode, year));
    p.then((d) => alive && setRaw(d))
      .catch((e) => alive && !silent && setError(e))
      .finally(() => alive && !silent && setLoading(false));
    return () => {
      alive = false;
    };
  }, [supabase, regionCode, year, refreshTick]);

  // A new region/year starts a normal (non-silent) load.
  useEffect(() => setRefreshTick(0), [supabase, regionCode, year]);

  // One normalised list of CSOP submissions (upload + its extraction)
  const data = useMemo(() => {
    if (!raw) return null;
    const extBy = Object.fromEntries(raw.extractions.map((e) => [e.upload_id, e]));
    const documents = raw.uploads
      .map((u) => {
        const e = extBy[u.id];
        // Review status comes from the Official Matrix (official_reports.status) when present.
        const matrixStatus = u.status ? (u.status === "uploaded" ? "approved" : u.status) : null;
        const statusKey = matrixStatus || (!e ? "processing" : e.error ? "error" : e.review_status);
        const checks = e?.checks || [];
        const submitted = u.uploaded_at || u.created_at;
        const reviewed = u.status ? u.reviewed_at : e?.reviewed_at;
        return {
          id: u.id,
          region_code: u.region_code,
          year: u.year,
          quarter: normQuarter(u.quarter),
          file_name: u.file_name,
          submitted_at: submitted,
          validated_at: reviewed ?? null,
          validator_name: (u.status ? u.validator_name : e?.validator_name) ?? null,
          validator_comment: (u.status ? u.validator_comment : e?.validator_comment) ?? null,
          parseNote: !e ? "Reading the report… this page updates automatically" : e.error ? `Parser could not read the file: ${e.error}` : null,
          status: STATUS_LABEL[statusKey] || statusKey,
          statusKey,
          checks,
          checksPassed: checks.filter((c) => c.result === "PASS").length,
          checksTotal: checks.length,
          turnaround: daysBetween(submitted, reviewed),
        };
      })
      .filter((d) => d.quarter && isCsop(d.checks))
      .sort((a, b) => new Date(b.submitted_at) - new Date(a.submitted_at));
    // version number within each quarter (oldest = v1)
    QUARTERS.forEach((q) => {
      documents.filter((d) => d.quarter === q).reverse().forEach((d, i) => (d.version = i + 1));
    });
    return { ...raw, documents };
  }, [raw]);

  // Live update: while any upload has not been read by the parser yet, check again every 5 seconds
  // (the live parser reads new uploads within about 10 seconds). Stops after 10 minutes.
  const waitingForParser = Boolean(
    supabase && raw && raw.uploads.some((u) => !raw.extractions.some((e) => e.upload_id === u.id)),
  );
  useEffect(() => {
    if (!waitingForParser) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 10 * 60 * 1000) return clearInterval(timer);
      setRefreshTick((t) => t + 1);
    }, 5000);
    return () => clearInterval(timer);
  }, [waitingForParser]);

  const analytics = useMemo(() => {
    if (!data) return null;
    const { documents, programs: progsAll, crime: crimeAll, community: commAll, accomplishments: accAll = [] } = data;
    const inQ = (q) => quarter === "All" || q === quarter;

    const quarters = QUARTERS.map((q) => {
      const history = documents.filter((d) => d.quarter === q);
      const latest = history[0] ?? null;
      const approved = latest?.statusKey === "approved";
      return {
        quarter: q,
        latest,
        history,
        returnedCount: history.filter((d) => d.statusKey === "returned").length,
        programs: approved ? progsAll.filter((p) => p.upload_id === latest.id).length : 0,
        stations: approved ? new Set(crimeAll.filter((c) => c.upload_id === latest.id).map((c) => c.office)).size : 0,
      };
    });

    // figures come only from the approved (latest) version of each quarter
    const approvedIds = new Set(quarters.filter((q) => q.latest?.statusKey === "approved" && inQ(q.quarter)).map((q) => q.latest.id));
    const qOf = Object.fromEntries(documents.map((d) => [d.id, d.quarter]));
    const progs = progsAll.filter((p) => approvedIds.has(p.upload_id)).map((p) => ({ ...p, quarter: qOf[p.upload_id] }));
    const crime = crimeAll.filter((c) => approvedIds.has(c.upload_id)).map((c) => ({ ...c, quarter: qOf[c.upload_id] }));
    const comm = commAll.filter((c) => approvedIds.has(c.upload_id)).map((c) => ({ ...c, quarter: qOf[c.upload_id] }));
    const accs = accAll
      .filter((a) => approvedIds.has(a.upload_id))
      .map((a) => ({ ...a, quarter: qOf[a.upload_id] }))
      .sort((x, y) => (x.quarter || "").localeCompare(y.quarter || "") || x.pi_no - y.pi_no || x.item_no - y.item_no);
    const docs = documents.filter((d) => inQ(d.quarter));
    const inScope = quarters.filter((q) => inQ(q.quarter));

    const count = (rows, key) => {
      const m = {};
      rows.forEach((r) => (m[r[key] || "Unspecified"] = (m[r[key] || "Unspecified"] || 0) + 1));
      return Object.entries(m).map(([name, n]) => ({ name, programs: n })).sort((a, b) => b.programs - a.programs);
    };

    // focus areas: every known focus (0 included), then any other label, Unclassified last.
    // A program counts under each focus area it is tagged with (focus_tags), so the bars can
    // add up to more than the number of programs. Each row carries its programs for the modal.
    const focusMap = Object.fromEntries([...FOCUS_AREAS, UNCLASSIFIED].map((f) => [f, []]));
    progs.forEach((p) => {
      const tags = Array.isArray(p.focus_tags) && p.focus_tags.length ? p.focus_tags : [p.focus];
      [...new Set(tags.map(normFocus))].forEach((f) => (focusMap[f] ??= []).push(p));
    });
    const byProgName = (x, y) => (x.quarter || "").localeCompare(y.quarter || "") || (x.name || "").localeCompare(y.name || "");
    const focusRow = (f) => ({ focus: f, programs: focusMap[f].length, list: [...focusMap[f]].sort(byProgName) });
    const others = Object.keys(focusMap).filter((f) => !FOCUS_AREAS.includes(f) && f !== UNCLASSIFIED);
    const byFocus = [
      ...[...FOCUS_AREAS, ...others].map(focusRow).sort((x, y) => y.programs - x.programs),
      focusRow(UNCLASSIFIED), // always listed (0 when every program has a focus) so it can be opened
    ];

    // community measures: one row per measure, value per quarter
    const measures = {};
    comm.forEach((c) => {
      const r = (measures[c.measure] ??= { measure: c.measure, total: 0, needsCheck: false, byQuarter: {} });
      r.byQuarter[c.quarter] = c.value;
      r.total += Number(c.value) || 0;
      r.needsCheck = r.needsCheck || c.needs_check;
    });

    return {
      kpis: {
        approved: inScope.filter((q) => q.latest?.statusKey === "approved").length,
        quartersInScope: inScope.length,
        firstPass: inScope.filter((q) => q.latest?.statusKey === "approved" && q.returnedCount === 0).length,
        decidedQuarters: inScope.filter((q) => ["approved", "returned"].includes(q.latest?.statusKey)).length,
        medianTurnaround: median(docs.map((d) => d.turnaround)),
        programs: progs.length,
        stations: new Set(crime.map((c) => c.office)).size,
      },
      quarters,
      perQuarter: quarters.map((q) => ({ quarter: q.quarter, Programs: q.programs })),
      turnaround: QUARTERS.map((q) => ({
        quarter: q,
        region: median(documents.filter((d) => d.quarter === q).map((d) => d.turnaround)),
        national: data.benchmark.find((b) => normQuarter(b.quarter) === q)?.median_days ?? null,
      })),
      hasBenchmark: data.benchmark.length > 0,
      byFocus,
      // "province" holds the city / province (or district, or Region-wide) the program is credited to
      byProvince: count(progs, "province")
        .map((r) => ({
          province: r.name,
          programs: r.programs,
          // the programs credited to this city / province, for the modal
          list: progs.filter((p) => (p.province || "Unspecified") === r.name).sort(
            (x, y) => (x.quarter || "").localeCompare(y.quarter || "") || (x.name || "").localeCompare(y.name || "")),
        }))
        .sort((x, y) => (x.province === "Region-wide") - (y.province === "Region-wide")),
      accomplishments: accs,
      indicatorSummary: summariseIndicators(accs, inScope.map((q) => q.quarter)),
      crime: [...crime].sort((a, b) => (a.quarter < b.quarter ? 1 : -1)),
      community: Object.values(measures).sort((a, b) => b.total - a.total),
      recent: docs,
      returnedNotes: docs.filter((d) => d.statusKey === "returned" || d.statusKey === "error"),
    };
  }, [data, quarter]);

  return { analytics, data, loading, error };
}
