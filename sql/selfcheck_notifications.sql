-- Already applied to Supabase on 2026-12-13 (migration "selfcheck_notifications"). Kept here for the record.
-- Log of "draft passed the Regional Draft Self-Check" confirmation emails.
-- Used by the Edge Function notify-selfcheck-passed to stop repeat sends (same file within 10 minutes)
-- and to cap each Regional Office address at 20 confirmations a day.

create table if not exists public.selfcheck_notifications (
  id           bigint generated always as identity primary key,
  email        text not null,
  region_code  text not null,
  region_label text not null,
  report_year  text not null,
  quarter      text not null,
  file_name    text not null,
  status       text not null check (status in ('sent','failed')),
  error        text,
  created_at   timestamptz not null default now()
);
create index if not exists selfcheck_notifications_email_time on public.selfcheck_notifications (lower(email), created_at desc);
-- Only the Edge Function (service role) reads or writes this table.
alter table public.selfcheck_notifications enable row level security;

-- Applied 2026-12-13 (migration "selfcheck_notifications_period_note"):
-- set when the report did not state its quarter/year and the region confirmed the period with the tick box.
alter table public.selfcheck_notifications add column if not exists period_note text;
