-- Already applied to Supabase on 2026-12-12 (migration "feedback_email_notifications"). Kept here for the record.
-- Email the region when CPCS posts executive feedback.
create extension if not exists pg_net;

alter table public.executive_feedback
  add column if not exists email_status  text,
  add column if not exists email_to      text,
  add column if not exists email_sent_at timestamptz,
  add column if not exists email_error   text;

-- Feedback posted before this feature existed is never emailed.
update public.executive_feedback set email_status = 'skipped' where email_status is null;

alter table public.executive_feedback alter column email_status set default 'pending';

do $$ begin
  alter table public.executive_feedback
    add constraint executive_feedback_email_status_chk
    check (email_status in ('pending','sending','sent','failed','skipped'));
exception when duplicate_object then null; end $$;

-- After an executive's feedback is saved, ask the notify-region-feedback function to email the region.
-- The function only acts on rows still marked 'pending', so this call cannot be abused to resend.
create or replace function public.notify_region_feedback()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.author_role = 'executive' and new.email_status = 'pending' then
    perform net.http_post(
      url     := 'https://bbdmueagvlxpefgwkpft.supabase.co/functions/v1/notify-region-feedback',
      body    := jsonb_build_object('feedback_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json'),
      timeout_milliseconds := 15000
    );
  elsif new.author_role <> 'executive' then
    update public.executive_feedback set email_status = 'skipped' where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists executive_feedback_notify on public.executive_feedback;
create trigger executive_feedback_notify
  after insert on public.executive_feedback
  for each row execute function public.notify_region_feedback();
