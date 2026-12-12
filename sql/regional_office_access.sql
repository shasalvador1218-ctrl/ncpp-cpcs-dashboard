-- Already applied to Supabase on 2026-12-12 (migration "regional_office_access"). Kept here for the record.
-- Regional Office logins (regional_focal_persons) see ONLY their own region in the Intelligent Data Review.
-- An active Regional Focal Person email is always treated as regional, even if it is also in validators.

create or replace function public.idr_my_region()
returns text language sql stable security definer set search_path = public as $$
  select f.region_code from public.regional_focal_persons f
  where lower(f.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and f.active
  limit 1;
$$;

create or replace function public.is_validator()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.validators v
                 where lower(v.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and v.active)
     and public.idr_my_region() is null;
$$;

create or replace function public.idr_is_validator()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_validator();
$$;

create or replace function public.idr_can_read(r text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_validator() or (public.idr_my_region() is not null and public.idr_my_region() = r);
$$;

drop policy if exists rfp_own_row on public.regional_focal_persons;
create policy rfp_own_row on public.regional_focal_persons for select
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists "regional read own reports" on public.official_reports;
create policy "regional read own reports" on public.official_reports for select
  using (region_code = public.idr_my_region());

drop policy if exists "regional read own files" on storage.objects;
create policy "regional read own files" on storage.objects for select
  using (bucket_id = 'official-reports' and exists (
    select 1 from public.official_reports r
    where r.file_path = storage.objects.name and r.region_code = public.idr_my_region()));

drop policy if exists ef_regional_reply on public.executive_feedback;
create policy ef_regional_reply on public.executive_feedback for insert
  with check (author_role = 'regional' and decision is null and region_code = public.idr_my_region()
              and exists (select 1 from public.official_reports r
                          where r.id = document_id and r.region_code = public.idr_my_region()));
