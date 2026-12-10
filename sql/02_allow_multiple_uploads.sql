-- Official Matrix: keep every upload in the list.
-- Before this change, a region could have only ONE report per report type and
-- quarter, so a second upload (by you or another validator) replaced the first.
-- This removes that limit. The same exact file is still blocked (file_hash stays unique).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table public.official_reports
  drop constraint if exists official_reports_region_code_report_type_year_quarter_key;

-- Keeps period lookups fast now that the unique index is gone.
create index if not exists official_reports_period_idx
  on public.official_reports (year, quarter, region_code, report_type, uploaded_at desc);
