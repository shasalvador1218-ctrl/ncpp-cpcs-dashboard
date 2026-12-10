-- Official Matrix portal: tables, access rules, storage.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.

-- 1. Who may use the portal (matched by sign-in email) ----------------------
create table if not exists public.validators (
  email      text primary key,
  full_name  text not null,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.is_validator()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.validators v
    where lower(v.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and v.active
  );
$$;
revoke all on function public.is_validator() from public;
grant execute on function public.is_validator() to authenticated;

-- 2. Registered contact email per region (receives the auto-reply) ----------
create table if not exists public.region_contacts (
  region_code   text primary key,
  region_name   text not null,
  contact_email text not null
);

-- 3. The reports -------------------------------------------------------------
create table if not exists public.official_reports (
  id                uuid primary key default gen_random_uuid(),
  region_code       text not null,
  report_type       text not null,
  year              int  not null,
  quarter           text not null check (quarter in ('Q1','Q2','Q3','Q4')),
  file_name         text not null,
  file_path         text not null,
  file_hash         text not null unique,
  parsed_data       jsonb not null default '{}'::jsonb,
  region_summary    text,
  status            text not null default 'for_review'
                    check (status in ('for_review','uploaded','returned')),
  validator_email   text,
  validator_name    text,
  validator_comment text,
  uploaded_at       timestamptz not null default now(),
  reviewed_at       timestamptz,
  receipt_status    text not null default 'not_sent'
                    check (receipt_status in ('not_sent','sent','failed')),
  receipt_sent_at   timestamptz,
  receipt_error     text,
  -- No unique (region, type, year, quarter): every upload is kept as its own row,
  -- so several validators can upload for the same region and period.
  constraint returned_needs_comment
    check (status <> 'returned' or length(trim(coalesce(validator_comment, ''))) > 0)
);

-- Date uploaded is set by the database, never by the browser.
create or replace function public.om_set_uploaded_at()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.file_hash is distinct from old.file_hash then
    new.uploaded_at := now();
  end if;
  return new;
end $$;

drop trigger if exists om_set_uploaded_at on public.official_reports;
create trigger om_set_uploaded_at
  before insert or update on public.official_reports
  for each row execute function public.om_set_uploaded_at();

-- 4. Access rules ------------------------------------------------------------
alter table public.validators      enable row level security;
alter table public.region_contacts enable row level security;
alter table public.official_reports enable row level security;

drop policy if exists "own validator row" on public.validators;
create policy "own validator row" on public.validators
  for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists "validators read contacts" on public.region_contacts;
create policy "validators read contacts" on public.region_contacts
  for select to authenticated using (public.is_validator());

drop policy if exists "validators read reports" on public.official_reports;
create policy "validators read reports" on public.official_reports
  for select to authenticated using (public.is_validator());

drop policy if exists "validators add reports" on public.official_reports;
create policy "validators add reports" on public.official_reports
  for insert to authenticated with check (public.is_validator());

drop policy if exists "validators update reports" on public.official_reports;
create policy "validators update reports" on public.official_reports
  for update to authenticated
  using (public.is_validator()) with check (public.is_validator());

-- 5. File storage (private bucket) ------------------------------------------
insert into storage.buckets (id, name, public)
values ('official-reports', 'official-reports', false)
on conflict (id) do nothing;

drop policy if exists "validators upload files" on storage.objects;
create policy "validators upload files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'official-reports' and public.is_validator());

drop policy if exists "validators read files" on storage.objects;
create policy "validators read files" on storage.objects
  for select to authenticated
  using (bucket_id = 'official-reports' and public.is_validator());

-- 6. YOUR DATA: edit and run these after the tables exist ---------------------
-- Add each CPCS validator. The email must match their Supabase Auth user.
-- insert into public.validators (email, full_name)
-- values ('sha.salvador1218@gmail.com', 'Sha Salvador');
--
-- Add each region's registered contact email.
-- insert into public.region_contacts (region_code, region_name, contact_email) values
--   ('R3', 'Region III', 'REPLACE_WITH_REGION_III_EMAIL'),
--   ('NCR', 'NCR', 'REPLACE_WITH_NCR_EMAIL');
