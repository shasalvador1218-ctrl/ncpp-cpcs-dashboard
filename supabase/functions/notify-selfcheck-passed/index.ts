// Supabase Edge Function: notify-selfcheck-passed
//
// Emails a Regional Office when its draft CSOP report passes the Regional Draft Self-Check
// (Sub-Panel A of the regional access modal). The email says the draft went through the
// regional draft checking and is now for submission to CPCS.
//
// Called from the browser by the self-check modal with:
//   { email, region, quarter, year, file_name }
//
// Safeguards (the modal has no real sign-in, so the function checks everything itself):
//   - `email` must be a registered Regional Office email: an ACTIVE row in regional_focal_persons
//     or a contact_email in region_contacts, registered for the region picked in the modal.
//     The email only ever goes to that registered address.
//   - The same file is confirmed at most once per 10 minutes, and each address gets at most
//     20 confirmations a day (logged in selfcheck_notifications).
//
// The email goes out from the office Gmail through the same Google Apps Script web app as
// notify-region-feedback (apps-script/FeedbackMailer.gs). Secrets: APPS_SCRIPT_URL,
// APPS_SCRIPT_SECRET, optional REPLY_CONTACT, PORTAL_URL.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SUBMISSION_EMAIL = Deno.env.get("REPLY_CONTACT") ?? "cppd.cpcs@napolcom.gov.ph";
const PORTAL_URL = Deno.env.get("PORTAL_URL") ?? "https://ncpp-cpcs-dashboard.vercel.app";
const DUPLICATE_WINDOW_MIN = 10;
const DAILY_LIMIT = 20;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10 };
function romanToInt(s: string): number {
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ROMAN[s[i]] ?? 0;
    const next = ROMAN[s[i + 1]] ?? 0;
    total += v < next ? -v : v;
  }
  return total;
}

/**
 * One key per region, so the modal's labels ("Regional Office V", "National Capital Region (NCR)")
 * match the codes stored in regional_focal_persons ("RO V", "R0 V", "R1", "NCR", ...).
 */
function regionKey(raw: string): string {
  const s = String(raw ?? "").toUpperCase().replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (/\bNCR\b|NATIONAL CAPITAL/.test(s)) return "NCR";
  if (/\bCAR\b|CORDILLERA/.test(s)) return "CAR";
  if (/CALABARZON|\bIV ?-? ?A\b|\b4 ?-? ?A\b|^R[O0]? ?(?:IV|4) ?-? ?A$/.test(s)) return "4A";
  if (/MIMAROPA|\bIV ?-? ?B\b|\b4 ?-? ?B\b|^R[O0]? ?(?:IV|4) ?-? ?B$/.test(s)) return "4B";
  if (/\bNIR\b|NEGROS/.test(s)) return "NIR";
  if (/BARMM|BANGSAMORO/.test(s)) return "BARMM";
  const m = s.match(/\b(?:REGIONAL OFFICE|REGION|RO|R0|R)\s*(?:NO\.?\s*)?([IVX]+|\d{1,2})\b/);
  if (!m) return s;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : romanToInt(m[1]);
  return n ? String(n) : s;
}

function prettyQuarter(q: string): string {
  return ({ Q1: "1st Quarter", Q2: "2nd Quarter", Q3: "3rd Quarter", Q4: "4th Quarter" } as Record<string, string>)[q] ?? q;
}

function nowManila(): string {
  return new Date().toLocaleString("en-PH", {
    month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila",
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only." }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const regionLabel = String(body.region ?? "").trim().slice(0, 120);
    const quarter = String(body.quarter ?? "").trim().toUpperCase();
    const year = String(body.year ?? "").trim();
    const fileName = String(body.file_name ?? "").trim().slice(0, 255);
    // Parts of the reporting period the report itself does not state ("quarter", "year"),
    // which the region then confirmed with the tick box in the self-check.
    const periodUnstated = (Array.isArray(body.period_unstated) ? body.period_unstated : [])
      .map((v: unknown) => String(v)).filter((v: string) => v === "quarter" || v === "year");
    const periodConfirmed = body.period_confirmed === true;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "A valid Regional Office email is required." }, 400);
    if (!regionLabel || !/^Q[1-4]$/.test(quarter) || !/^20\d\d$/.test(year) || !fileName) {
      return json({ error: "region, quarter, year and file_name are required." }, 400);
    }

    if (periodUnstated.length && !periodConfirmed) {
      return json({ sent: false, reason: "period_unconfirmed",
        error: "Confirm the reporting period in the self-check before the confirmation email is sent." }, 400);
    }

    // 1. The address must be a registered Regional Office email for the selected region:
    //    an active Regional Focal Person, or the region's contact email in region_contacts.
    const [{ data: rfpRows }, { data: contactRows }] = await Promise.all([
      admin.from("regional_focal_persons").select("email, region_code").ilike("email", email).eq("active", true),
      admin.from("region_contacts").select("contact_email, region_code").ilike("contact_email", email),
    ]);
    const registered = [
      ...(rfpRows ?? []).map((r: any) => ({ email: String(r.email), region_code: String(r.region_code) })),
      ...(contactRows ?? []).map((r: any) => ({ email: String(r.contact_email), region_code: String(r.region_code) })),
    ].filter((r) => r.email.trim().toLowerCase() === email); // ilike treats "_" as a wildcard, so confirm exactly
    if (registered.length === 0) {
      return json({ sent: false, reason: "not_registered",
        error: `${email} is not a registered Regional Office email (Regional Focal Persons or Region Contacts), so no confirmation was sent.` }, 403);
    }
    const rfp = registered.find((r) => regionKey(r.region_code) === regionKey(regionLabel));
    if (!rfp) {
      const regions = [...new Set(registered.map((r) => r.region_code))].join(", ");
      return json({ sent: false, reason: "region_mismatch",
        error: `${email} is registered for ${regions}, not ${regionLabel}, so no confirmation was sent.` }, 403);
    }

    // 2. Limits: one confirmation per file per 10 minutes, and a daily cap per address.
    const since = new Date(Date.now() - DUPLICATE_WINDOW_MIN * 60_000).toISOString();
    const { count: recentSame } = await admin.from("selfcheck_notifications")
      .select("id", { count: "exact", head: true })
      .eq("email", email).eq("file_name", fileName).eq("quarter", quarter).eq("report_year", year)
      .eq("status", "sent").gte("created_at", since);
    if ((recentSame ?? 0) > 0) {
      return json({ sent: false, reason: "duplicate", to: email,
        error: "A confirmation for this file was already sent in the last few minutes." }, 200);
    }
    const dayAgo = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { count: today } = await admin.from("selfcheck_notifications")
      .select("id", { count: "exact", head: true }).eq("email", email).eq("status", "sent").gte("created_at", dayAgo);
    if ((today ?? 0) >= DAILY_LIMIT) {
      return json({ sent: false, reason: "daily_limit", error: "Daily confirmation limit reached for this address." }, 429);
    }

    const scriptUrl = Deno.env.get("APPS_SCRIPT_URL");
    const secret = Deno.env.get("APPS_SCRIPT_SECRET");
    if (!scriptUrl || !secret) return json({ error: "Email is not set up (APPS_SCRIPT_URL / APPS_SCRIPT_SECRET)." }, 500);

    const log = (status: "sent" | "failed", error: string | null = null) =>
      admin.from("selfcheck_notifications").insert({
        email, region_code: rfp.region_code, region_label: regionLabel, report_year: year, quarter,
        file_name: fileName, status, error: error?.slice(0, 500) ?? null,
        period_note: periodNote || null,
      });

    // 3. Build the message.
    const period = `${prettyQuarter(quarter)} CY ${year}`;
    const checkedAt = nowManila();
    const periodNote = periodUnstated.length
      ? `The report does not state its ${periodUnstated.join(" or ")}. The Regional Office confirmed in the self-check that it covers ${period}.`
      : "";
    const subject = `[Regional Draft Check passed] CSOP Report ${quarter} ${year} – ${regionLabel} – for submission to CPCS`;

    const text =
      `Good day, ${regionLabel}.\n\n` +
      `This confirms that your draft CSOP Report went through the Regional Draft Self-Check ` +
      `in the NCPP portal and passed the regional draft checking. It is now FOR SUBMISSION to the ` +
      `Crime Prevention and Coordination Service (CPCS).\n\n` +
      `Report: CSOP Report – ${period}\n` +
      `File: ${fileName}\n` +
      `Region: ${regionLabel}\n` +
      `Checked: ${checkedAt}\n` +
      (periodNote ? `Note: ${periodNote}\n` : "") + `\n` +
      `Next step: send the final, signed report to ${SUBMISSION_EMAIL} for human validation by CPCS.\n\n` +
      `Please note: the self-check covers the document type, region, reporting period and file readability only. ` +
      `It is not the official validation; CPCS will review the full content once you submit it.\n\n` +
      `Portal: ${PORTAL_URL}\n\n` +
      `This is an automated notice from the NCPP CSOP portal.`;

    const row = (k: string, v: string) =>
      `<tr><td style="padding:4px 12px 4px 0;color:#718096;white-space:nowrap">${k}</td><td style="padding:4px 0">${v}</td></tr>`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1a202c;max-width:600px">
<p>Good day, <b>${esc(regionLabel)}</b>.</p>
<p>This confirms that your draft CSOP Report went through the <b>Regional Draft Self-Check</b> in the NCPP portal and
passed the regional draft checking.</p>
<div style="border-left:4px solid #2f855a;background:#f0fff4;padding:10px 14px;margin:12px 0">
<b style="color:#2f855a">Status: For submission to CPCS</b>
</div>
<table style="border-collapse:collapse;margin:12px 0">
${row("Report", `<b>CSOP Report – ${esc(period)}</b>`)}
${row("File", esc(fileName))}
${row("Region", esc(regionLabel))}
${row("Checked", esc(checkedAt))}
${periodNote ? row("Note", `<span style="color:#b7791f">${esc(periodNote)}</span>`) : ""}
</table>
<p><b>Next step:</b> send the final, signed report to
<a href="mailto:${esc(SUBMISSION_EMAIL)}">${esc(SUBMISSION_EMAIL)}</a> for human validation by CPCS.</p>
<p style="color:#4a5568;font-size:13px">The self-check covers the document type, region, reporting period and file
readability only. It is not the official validation; CPCS will review the full content once you submit it.</p>
<p style="color:#718096;font-size:12px">This is an automated notice from the <a href="${PORTAL_URL}">NCPP CSOP portal</a>.</p>
</div>`;

    // 4. Send from the office Gmail through the Apps Script web app.
    let result: any = null;
    try {
      const res = await fetch(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, // Apps Script reads e.postData.contents
        body: JSON.stringify({ secret, to: rfp.email, subject, text, html, replyTo: SUBMISSION_EMAIL }),
        redirect: "follow",
      });
      const raw = await res.text();
      try { result = JSON.parse(raw); } catch { result = { ok: false, error: `Unexpected reply from Apps Script (HTTP ${res.status}).` }; }
    } catch (e) {
      const msg = `Could not reach the Apps Script mailer: ${e instanceof Error ? e.message : e}`;
      await log("failed", msg);
      return json({ error: msg }, 502);
    }
    if (!result?.ok) {
      const msg = result?.error ?? "The Apps Script mailer did not send the email.";
      await log("failed", msg);
      return json({ error: msg }, 502);
    }

    await log("sent");
    // Return what was sent so the portal can show the region the exact email.
    return json({ sent: true, to: rfp.email, subject, text, checked_at: checkedAt, reply_to: SUBMISSION_EMAIL, period_note: periodNote || null });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unexpected error." }, 500);
  }
});
