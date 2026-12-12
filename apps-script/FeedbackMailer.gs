/**
 * NCPP – Feedback Mailer (Google Apps Script)
 *
 * Sends the "CPCS feedback" emails to the regions FROM the office Gmail account
 * (the account that owns this script, e.g. cppd.cpcs@napolcom.gov.ph).
 * The Supabase function "notify-region-feedback" calls this web app after an executive
 * clicks "Send feedback" in the Intelligent Data Review tab.
 *
 * ONE-TIME SETUP (signed in as the office Gmail account):
 *   1. Go to https://script.google.com > New project. Name it "NCPP Feedback Mailer".
 *   2. Replace everything in Code.gs with this file. Save.
 *   3. In the function dropdown at the top choose  setup  and click Run.
 *      Allow the permissions it asks for (send email as you).
 *      Open View > Logs (or Execution log): copy the SECRET it prints.
 *   4. Deploy > New deployment > type: Web app
 *        Execute as:      Me
 *        Who has access:  Anyone
 *      Click Deploy and copy the Web app URL (ends in /exec).
 *   5. Put both values into Supabase (Edge Functions > Secrets):
 *        APPS_SCRIPT_URL     = the Web app URL
 *        APPS_SCRIPT_SECRET  = the SECRET from step 3
 *
 * "Anyone" only means the URL can be called; without the SECRET every call is refused,
 * so nobody else can send mail through it.
 */

var SENDER_NAME = 'NAPOLCOM CPCS – NCPP Portal';

function setup() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('SECRET');
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('SECRET', secret);
  }
  // Touching MailApp here makes Google ask for the "send email" permission now.
  Logger.log('Daily emails left today: ' + MailApp.getRemainingDailyQuota());
  Logger.log('SECRET (paste into Supabase as APPS_SCRIPT_SECRET): ' + secret);
}

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (!secret || data.secret !== secret) return reply_({ ok: false, error: 'Not authorized (secret mismatch).' });

    var to = String(data.to || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return reply_({ ok: false, error: 'Invalid recipient: ' + to });
    if (!data.subject || !data.text) return reply_({ ok: false, error: 'subject and text are required.' });
    if (MailApp.getRemainingDailyQuota() < 1) return reply_({ ok: false, error: 'Daily Gmail sending limit reached. Retry tomorrow.' });

    var options = { name: SENDER_NAME, htmlBody: data.html || undefined };
    if (data.replyTo) options.replyTo = String(data.replyTo);
    MailApp.sendEmail(to, String(data.subject), String(data.text), options);

    return reply_({ ok: true });
  } catch (err) {
    return reply_({ ok: false, error: String(err && err.message || err) });
  }
}

// Visiting the URL in a browser shows this, which confirms the deployment is live.
function doGet() {
  return reply_({ ok: true, service: 'NCPP Feedback Mailer' });
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
