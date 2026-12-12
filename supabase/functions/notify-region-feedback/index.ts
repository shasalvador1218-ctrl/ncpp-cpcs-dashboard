// Supabase Edge Function: notify-region-feedback
//
// Emails a region when CPCS posts executive feedback on one of its CSOP reports.
// Called two ways:
//   1. By the database trigger on executive_feedback (body: { feedback_id }) right after "Send feedback".
//      Only rows still marked email_status = 'pending' are sent, so the call cannot be used to resend.
//   2. By a signed-in validator from the portal's "Retry" link (body: { feedback_id, retry: true })
//      for a row whose email failed.
//
// The email goes out from the office Gmail account through a Google Apps Script web app
// (see apps-script/FeedbackMailer.gs). Secrets: APPS_SCRIPT_URL, APPS_SCRIPT_SECRET, optional REPLY_CONTACT.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const PORTAL_URL = Deno.env.get("PORTAL_URL") ?? "https://ncpp-cpcs-dashboard.vercel.app";

const SUBJECTS: Record<string, (r: string) => string> = {
  "Needs clarification": (r) => `[Action needed] CPCS feedback on your ${r} report`,
  "Commended": (r) => `Your ${r} report was commended by CPCS`,
  "Acknowledged": (r) => `CPCS acknowledged your ${r} report`,
};

const INTRO: Record<string, string> = {
  "Needs clarification": "CPCS has reviewed your report and needs clarification on the point below. Please attend to it at the soonest possible time.",
  "Commended": "CPCS has reviewed your report and commended it. Please see the note below.",
  "Acknowledged": "CPCS has reviewed and acknowledged your report. Please see the note below.",
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-PH", {
    month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila",
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let claimedId: number | null = null;

  try {
    const body = await req.json().catch(() => ({}));
    const id = Number(body.feedback_id);
    if (!Number.isFinite(id)) return json({ error: "feedback_id is required." }, 400);

    // A retry is only allowed for a signed-in CPCS validator, and only for a failed email.
    let from = ["pending"];
    if (body.retry) {
      const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("PUBLISHABLE_KEY")!;
      const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      const { data: ok } = await caller.rpc("is_validator");
      if (ok !== true) return json({ error: "Not authorized." }, 403);
      from = ["failed"];
    }

    // Claim the row so two calls can never send the same email twice.
    const { data: claimed } = await admin.from("executive_feedback")
      .update({ email_status: "sending", email_error: null })
      .eq("id", id).eq("author_role", "executive").in("email_status", from)
      .select("*").maybeSingle();
    if (!claimed) return json({ error: "Nothing to send for this feedback (already sent, or not CPCS feedback)." }, 409);
    claimedId = claimed.id;

    const fail = async (msg: string, status = 502) => {
      await admin.from("executive_feedback").update({ email_status: "failed", email_error: msg.slice(0, 500) }).eq("id", id);
      return json({ error: msg }, status);
    };

    const { data: report } = await admin.from("official_reports")
      .select("report_type, year, quarter, file_name").eq("id", claimed.document_id).maybeSingle();
    const { data: contact } = await admin.from("region_contacts")
      .select("region_name, contact_email").eq("region_code", claimed.region_code).maybeSingle();
    const to = (contact?.contact_email ?? "").replace(/[^\x21-\x7E]/g, "");
    if (!to) return await fail(`No contact email for ${claimed.region_code}. Add it to region_contacts, then Retry.`, 400);

    const scriptUrl = Deno.env.get("APPS_SCRIPT_URL");
    const secret = Deno.env.get("APPS_SCRIPT_SECRET");
    if (!scriptUrl || !secret) return await fail("Email is not set up yet (APPS_SCRIPT_URL / APPS_SCRIPT_SECRET).", 500);

    // Build the message.
    const replyContact = Deno.env.get("REPLY_CONTACT") ?? "cppd.cpcs@napolcom.gov.ph";
    const decision = claimed.decision ?? "Acknowledged";
    const regionName = contact?.region_name ?? claimed.region_code;
    const reportLabel = report ? `${report.report_type} ${report.quarter} ${report.year}` : "CSOP";
    const subject = (SUBJECTS[decision] ?? SUBJECTS["Acknowledged"])(reportLabel);
    const intro = INTRO[decision] ?? INTRO["Acknowledged"];

    const text =
      `Good day, ${regionName}.\n\n${intro}\n\n` +
      `Report: ${reportLabel}${report?.file_name ? ` (${report.file_name})` : ""}\n` +
      `Decision: ${decision}\n` +
      `Feedback from ${claimed.author_name} (CPCS), ${fmt(claimed.created_at)}:\n"${claimed.comment}"\n\n` +
      `You can view the full feedback in the NCPP portal: ${PORTAL_URL}\n` +
      `For concerns, reply to this email or contact ${replyContact}.\n\n` +
      `This is an automated notice from the NCPP CSOP portal.`;

    const accent = decision === "Needs clarification" ? "#b7791f" : decision === "Commended" ? "#2f855a" : "#2b6cb0";
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1a202c;max-width:600px">
<p>Good day, <b>${esc(regionName)}</b>.</p>
<p>${esc(intro)}</p>
<table style="border-collapse:collapse;margin:12px 0">
<tr><td style="padding:4px 12px 4px 0;color:#718096">Report</td><td style="padding:4px 0"><b>${esc(reportLabel)}</b>${report?.file_name ? ` <span style="color:#718096">(${esc(report.file_name)})</span>` : ""}</td></tr>
<tr><td style="padding:4px 12px 4px 0;color:#718096">Decision</td><td style="padding:4px 0"><b style="color:${accent}">${esc(decision)}</b></td></tr>
<tr><td style="padding:4px 12px 4px 0;color:#718096">From</td><td style="padding:4px 0">${esc(claimed.author_name)} (CPCS), ${esc(fmt(claimed.created_at))}</td></tr>
</table>
<div style="border-left:4px solid ${accent};background:#f7fafc;padding:10px 14px;margin:12px 0">${esc(claimed.comment).replace(/\n/g, "<br>")}</div>
<p>View the full feedback in the <a href="${PORTAL_URL}">NCPP portal</a>. For concerns, reply to this email or contact ${esc(replyContact)}.</p>
<p style="color:#718096;font-size:12px">This is an automated notice from the NCPP CSOP portal.</p>
</div>`;

    // Send from the office Gmail through the Apps Script web app.
    let result: any = null;
    try {
      const res = await fetch(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, // Apps Script reads e.postData.contents
        body: JSON.stringify({ secret, to, subject, text, html, replyTo: replyContact }),
        redirect: "follow",
      });
      const raw = await res.text();
      try { result = JSON.parse(raw); } catch { result = { ok: false, error: `Unexpected reply from Apps Script (HTTP ${res.status}).` }; }
    } catch (e) {
      return await fail(`Could not reach the Apps Script mailer: ${e instanceof Error ? e.message : e}`);
    }
    if (!result?.ok) return await fail(result?.error ?? "The Apps Script mailer did not send the email.");

    await admin.from("executive_feedback").update({
      email_status: "sent", email_to: to, email_sent_at: new Date().toISOString(), email_error: null,
    }).eq("id", id);
    return json({ sent: true, to });
  } catch (e) {
    if (claimedId !== null) {
      await admin.from("executive_feedback").update({ email_status: "failed", email_error: String(e).slice(0, 500) }).eq("id", claimedId);
    }
    return json({ error: e instanceof Error ? e.message : "Unexpected error." }, 500);
  }
});
