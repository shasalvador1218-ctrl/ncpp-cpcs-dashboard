// Supabase Edge Function: preview or send the auto-reply to a region.
// Body: { report_id: string, preview?: boolean, resend?: boolean }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-PH", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("PUBLISHABLE_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // 1. Only signed-in, active validators may call this function.
    const caller = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: allowed } = await caller.rpc("is_validator");
    if (allowed !== true) return json({ error: "Not authorized." }, 403);

    const { report_id, preview, resend } = await req.json();
    if (!report_id) return json({ error: "report_id is required." }, 400);

    // 2. Load the report and the region's registered contact.
    const admin = createClient(url, service);
    const { data: report } = await admin
      .from("official_reports").select("*").eq("id", report_id).maybeSingle();
    if (!report) return json({ error: "Report not found." }, 404);
    if (report.status !== "uploaded") {
      return json({ error: "Only reports marked as Uploaded can be confirmed to the region." }, 400);
    }

    const { data: contact } = await admin
      .from("region_contacts").select("region_name, contact_email")
      .eq("region_code", report.region_code).maybeSingle();
    if (!contact?.contact_email) {
      return json({
        error: `No registered contact email for ${report.region_code}. Add it to region_contacts.`,
      }, 400);
    }

    // 3. Build the message on the server so the preview and the email always match.
    const replyContact = Deno.env.get("REPLY_CONTACT") ?? "cppd.cpcs@napolcom.gov.ph";
    const subject = `Your ${report.report_type} report has been verified and uploaded`;
    const text =
      `Good day, ${contact.region_name}.\n\n` +
      `This confirms that your ${report.report_type} report for ${report.year} ${report.quarter} ` +
      `(${report.file_name}) has been verified by ${report.validator_name ?? "a CPCS validator"} ` +
      `and uploaded to the Official Matrix dashboard on ${fmtDate(report.uploaded_at)}.\n\n` +
      `This is an automated message. Please do not reply. For concerns, contact ${replyContact}.`;

    if (preview) return json({ to: contact.contact_email, subject, text });

    if (report.receipt_status === "sent" && !resend) {
      return json({ error: "The auto-reply was already sent for this report." }, 409);
    }

    // 4. Send through Resend, then record the result.
    const apiKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("RECEIPT_FROM");
    if (!apiKey || !from) {
      return json({ error: "Email service is not configured (RESEND_API_KEY, RECEIPT_FROM)." }, 500);
    }

    // Remove spaces and invisible characters that can hide in a pasted address.
    const toEmail = contact.contact_email.replace(/[^\x21-\x7E]/g, "");

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [toEmail], subject, text }),
    });

    if (!res.ok) {
      const detail = (await res.text()).slice(0, 500);
      await admin.from("official_reports")
        .update({ receipt_status: "failed", receipt_error: detail }).eq("id", report_id);
      let reason = "";
      try { reason = JSON.parse(detail).message ?? ""; } catch { /* not JSON */ }
      return json({
        error: `The email service rejected the message${reason ? `: ${reason}` : ""}. You can retry.`,
      }, 502);
    }

    await admin.from("official_reports").update({
      receipt_status: "sent",
      receipt_sent_at: new Date().toISOString(),
      receipt_error: null,
    }).eq("id", report_id);

    return json({ sent: true });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unexpected error." }, 500);
  }
});