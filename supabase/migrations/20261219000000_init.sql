-- ===========================================================================
-- Phase 2 — initial schema: reports, leads, report↔lead association, RLS.
--
-- Apply with:  supabase db push   (or paste into the SQL editor)
--
-- Access model (assignment security requirements):
--   * The app talks to Postgres ONLY through the server-side adapter using
--     SUPABASE_SECRET_KEY, which bypasses row-level security. That key never
--     leaves the server (src/lib/db/server.ts is `server-only`).
--   * Public roles (anon / authenticated) get ZERO policies here, so every
--     table denies all direct reads and writes. Sharing a report works by
--     PUBLIC report id only — there is no "list reports" path anywhere.
--   * Contact data lives only in `leads` / `report_deliveries`; report
--     snapshots never contain emails or company names.
-- ===========================================================================

-- ----------------------------------------------------------------- reports
create table if not exists public.reports (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  -- Client-generated idempotency key: retries reuse the same report row.
  request_id     text not null unique,
  schema_version integer not null check (schema_version > 0),
  -- The public, versioned report payload (totals + engine lines).
  snapshot       jsonb not null
);

comment on table public.reports is
  'Public cost reports. snapshot is safe to share; never stores contact data.';

create index if not exists reports_created_at_idx
  on public.reports (created_at desc);

-- ------------------------------------------------------------------- leads
create table if not exists public.leads (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email      text not null,
  kind       text not null check (
    kind in ('meterline', 'price-drop', 'report-request')
  ),
  -- Optional profile fields (Phase 4 enrichment); null when not provided.
  company    text,
  role       text,
  spend_band text,
  -- Signup dedupe is per (email, kind): one row per address per CTA.
  unique (email, kind)
);

comment on table public.leads is
  'Private contact data. Never exposed via any API or public page.';

create index if not exists leads_email_idx on public.leads (email);

-- -------------------------------------------------------- report_deliveries
create table if not exists public.report_deliveries (
  lead_id    uuid not null references public.leads (id) on delete cascade,
  report_id  uuid not null references public.reports (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (lead_id, report_id)
);

comment on table public.report_deliveries is
  'Private lead↔report association (who asked for which report).';

-- ------------------------------------------------------------ RLS lockdown
-- Enable RLS everywhere. With no policies defined, anon/authenticated are
-- denied on every table; the secret key used by the server adapter bypasses
-- RLS, which is exactly why it must stay server-side.
alter table public.reports           enable row level security;
alter table public.leads             enable row level security;
alter table public.report_deliveries enable row level security;

-- Explicit table grants also support projects without automatic Data API grants.
revoke all on public.reports, public.leads, public.report_deliveries
  from public, anon, authenticated;
grant select, insert on public.reports, public.leads, public.report_deliveries
  to service_role;
