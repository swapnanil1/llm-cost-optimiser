-- Apply after 20261219000000_init.sql. No customer data is removed.
begin;

alter table public.report_deliveries
  add column if not exists status text not null default 'pending'
    check (status in ('pending','accepted','failed')),
  add column if not exists first_attempt_at timestamptz,
  add column if not exists accepted_at timestamptz,
  add column if not exists provider_id text;

grant update (status, first_attempt_at, accepted_at, provider_id)
  on public.report_deliveries to service_role;

-- Resend deduplicates a stable key for 24h. Stop uncertain retries before
-- that window closes. Only the first caller establishes the retry deadline.
create or replace function public.begin_delivery(p_lead uuid, p_report uuid)
returns text language plpgsql security invoker set search_path = '' as $$
declare d public.report_deliveries%rowtype;
begin
  select * into strict d from public.report_deliveries
    where lead_id=p_lead and report_id=p_report for update;
  if d.status='accepted' then return 'accepted'; end if;
  if d.first_attempt_at <= now() - interval '23 hours' then return 'expired'; end if;
  update public.report_deliveries
    set status='pending',first_attempt_at=coalesce(first_attempt_at,now())
    where lead_id=p_lead and report_id=p_report;
  return 'send';
end;
$$;

-- One row per hashed address and endpoint, plus one daily AI spend row.
create table if not exists public.usage_limits (
  bucket text primary key,
  window_start timestamptz not null,
  used integer not null check (used >= 0)
);
alter table public.usage_limits enable row level security;
revoke all on public.usage_limits from public,anon,authenticated;
grant insert,select,update,delete on public.usage_limits to service_role;
create index if not exists usage_limits_expiry on public.usage_limits(window_start);

-- Conditional UPSERT serializes concurrent reservations on the bucket.
-- The AI budget is measured in millionths of a US dollar.
create or replace function public.reserve_usage(p_scope text,p_subject text,p_amount integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  ceiling integer;
  start_at timestamptz;
begin
  ceiling := case p_scope when 'intake' then 5 when 'reports' then 20
    when 'leads' then 10 when 'recipient' then 3 when 'ai' then 5000000 end;
  if ceiling is null or p_amount is null or p_amount < 1 or p_amount > ceiling
    then return false; end if;
  if p_scope='ai' then
    start_at := date_trunc('day',now(),'UTC');
    p_subject := 'global';
  else
    start_at := date_bin(interval '10 minutes',now(),timestamptz '2000-01-01 UTC');
  end if;
  if random() < 0.01 then
    delete from public.usage_limits where window_start < now() - interval '2 days';
  end if;
  insert into public.usage_limits as u (bucket,window_start,used)
    values (p_scope || '/' || p_subject,start_at,p_amount)
  on conflict (bucket) do update set
    window_start=excluded.window_start,
    used=case when u.window_start < start_at then p_amount else u.used+p_amount end
  where u.window_start < start_at or (u.window_start=start_at and u.used <= ceiling-p_amount);
  return found;
end;
$$;

revoke execute on function public.reserve_usage(text,text,integer),
  public.begin_delivery(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_usage(text,text,integer),
  public.begin_delivery(uuid,uuid) to service_role;
commit;
