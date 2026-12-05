-- Moderation reports are private to administrators; warnings are visible only to their recipient.

create table if not exists public.otomo_moderation_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category text not null default 'sexual_chat' check (category = 'sexual_chat'),
  content text not null check (char_length(btrim(content)) between 1 and 4000),
  status text not null default 'new' check (status in ('new', 'reviewed', 'dismissed', 'warned')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days')
);

create index if not exists otomo_moderation_reports_review_idx
  on public.otomo_moderation_reports (status, created_at desc);
create index if not exists otomo_moderation_reports_expiry_idx
  on public.otomo_moderation_reports (expires_at);

alter table public.otomo_moderation_reports enable row level security;

drop policy if exists "otomo_moderation_reports: insert own" on public.otomo_moderation_reports;
create policy "otomo_moderation_reports: insert own" on public.otomo_moderation_reports
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "otomo_moderation_reports: admin read" on public.otomo_moderation_reports;
create policy "otomo_moderation_reports: admin read" on public.otomo_moderation_reports
  for select to authenticated using (public.is_admin() and expires_at > now());

drop policy if exists "otomo_moderation_reports: admin update" on public.otomo_moderation_reports;
create policy "otomo_moderation_reports: admin update" on public.otomo_moderation_reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "otomo_moderation_reports: admin delete" on public.otomo_moderation_reports;
create policy "otomo_moderation_reports: admin delete" on public.otomo_moderation_reports
  for delete to authenticated using (public.is_admin());

revoke insert on public.otomo_moderation_reports from anon, authenticated;
grant insert (content) on public.otomo_moderation_reports to authenticated;

create table if not exists public.otomo_user_warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  report_id uuid unique references public.otomo_moderation_reports (id) on delete set null,
  message text not null check (char_length(btrim(message)) between 1 and 500),
  sent_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  read_at timestamptz
);

create index if not exists otomo_user_warnings_recipient_idx
  on public.otomo_user_warnings (user_id, created_at desc);

alter table public.otomo_user_warnings enable row level security;

drop policy if exists "otomo_user_warnings: recipient read" on public.otomo_user_warnings;
create policy "otomo_user_warnings: recipient read" on public.otomo_user_warnings
  for select to authenticated using (user_id = auth.uid() and revoked_at is null);

drop policy if exists "otomo_user_warnings: admin read" on public.otomo_user_warnings;
create policy "otomo_user_warnings: admin read" on public.otomo_user_warnings
  for select to authenticated using (public.is_admin());

drop policy if exists "otomo_user_warnings: admin update" on public.otomo_user_warnings;
create policy "otomo_user_warnings: admin update" on public.otomo_user_warnings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "otomo_user_warnings: admin delete" on public.otomo_user_warnings;
create policy "otomo_user_warnings: admin delete" on public.otomo_user_warnings
  for delete to authenticated using (public.is_admin());

revoke insert on public.otomo_user_warnings from anon, authenticated;

create or replace function public.send_otomo_warning(p_report_id uuid, p_message text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  report public.otomo_moderation_reports%rowtype;
  warning_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;
  if char_length(btrim(p_message)) not between 1 and 500 then
    raise exception 'Warning message must be between 1 and 500 characters';
  end if;

  select * into report
  from public.otomo_moderation_reports
  where id = p_report_id and expires_at > now()
  for update;

  if not found or report.status in ('dismissed', 'warned') then
    raise exception 'This report is no longer available for warning';
  end if;

  insert into public.otomo_user_warnings (user_id, report_id, message, sent_by)
  values (report.user_id, report.id, btrim(p_message), auth.uid())
  returning id into warning_id;

  update public.otomo_moderation_reports
  set status = 'warned'
  where id = report.id;

  return warning_id;
end;
$$;

revoke all on function public.send_otomo_warning(uuid, text) from public;
grant execute on function public.send_otomo_warning(uuid, text) to authenticated;

create or replace function public.acknowledge_otomo_warning(p_warning_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.otomo_user_warnings
  set read_at = coalesce(read_at, now())
  where id = p_warning_id and user_id = auth.uid() and revoked_at is null;
  if not found then
    raise exception 'Warning not found or no longer active';
  end if;
end;
$$;

revoke all on function public.acknowledge_otomo_warning(uuid) from public;
grant execute on function public.acknowledge_otomo_warning(uuid) to authenticated;

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'otomo-moderation-report-retention') then
    perform cron.unschedule('otomo-moderation-report-retention');
  end if;
  perform cron.schedule(
    'otomo-moderation-report-retention',
    '0 3 * * *',
    'delete from public.otomo_moderation_reports where expires_at <= now()'
  );
end;
$$;
