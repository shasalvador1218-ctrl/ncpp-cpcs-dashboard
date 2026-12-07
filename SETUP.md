# Official Matrix portal - setup

Copy the folders in this zip into your project root (code_dap). Replace existing files of the same name.

1. Supabase > SQL Editor: run sql/01_official_matrix.sql
2. Insert your validators and region contacts (examples are commented at the bottom of the SQL).
3. Supabase > Authentication > Users: create each validator's account (same email as in `validators`).
4. Deploy the email function (Supabase CLI):
   supabase functions deploy send-region-receipt --no-verify-jwt
   supabase secrets set RESEND_API_KEY=... RECEIPT_FROM="CPCS <noreply@your-verified-domain>" REPLY_CONTACT=cppd.cpcs@napolcom.gov.ph
5. Restart: npm run dev

How it loads: Login -> fetchValidator() checks the email is active in `validators` -> portal opens (Matrix + Upload).
An authenticated email that is not on the list is signed out with a "not authorized" message.
