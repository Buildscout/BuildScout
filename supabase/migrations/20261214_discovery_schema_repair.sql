-- Repair the discovery schema on environments where the real-project
-- discovery migrations were merged to Git but not yet applied remotely.
-- Safe to run against an environment where some objects already exist.

create table if not exists public.source_registry (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  source_name text not null,
  jurisdiction text,
  authority text,
  source_type text,
  endpoint_url text,
  adapter_key text,
  refresh_cadence text,
  production_status text not null default 'planned'
    check (production_status in ('planned','testing','live','paused','error')),
  terms_reviewed boolean not null default false,
  coverage_mode text not null default 'supporting_evidence'
    check (coverage_mode in ('project_discovery','supporting_evidence','project_and_evidence')),
  country_code text,
  source_category text
    check (source_category in ('planning','procurement','bid_board','award','permit','project_directory','licensed_provider','other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists source_registry_status_idx
  on public.source_registry(production_status);
create index if not exists source_registry_country_idx
  on public.source_registry(country_code);
create index if not exists source_registry_category_idx
  on public.source_registry(source_category);

alter table public.source_registry enable row level security;
grant select on public.source_registry to authenticated;
grant select, insert, update, delete on public.source_registry to service_role;

drop policy if exists "Authenticated users read source registry" on public.source_registry;
create policy "Authenticated users read source registry"
on public.source_registry for select to authenticated using (true);

create table if not exists public.project_candidates (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.source_registry(id) on delete set null,
  external_id text,
  candidate_type text not null check (candidate_type in (
    'planning_application','procurement','bid_opportunity','development_announcement',
    'project_website','award_notice','permit','other'
  )),
  title text not null,
  description text,
  country_code text,
  region text,
  market text,
  street_address text,
  postal_code text,
  source_url text,
  document_url text,
  discovered_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  raw_payload jsonb not null default '{}'::jsonb,
  qualification_status text not null default 'new'
    check (qualification_status in ('new','qualified','rejected','merged')),
  qualification_score numeric(6,2) not null default 0,
  qualification_reasons jsonb not null default '[]'::jsonb,
  project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(source_id, external_id)
);

create index if not exists project_candidates_status_idx
  on public.project_candidates(qualification_status);
create index if not exists project_candidates_market_idx
  on public.project_candidates(country_code, region, market);
create index if not exists project_candidates_type_idx
  on public.project_candidates(candidate_type);
create index if not exists project_candidates_source_idx
  on public.project_candidates(source_id);
create index if not exists project_candidates_project_idx
  on public.project_candidates(project_id);

alter table public.project_candidates enable row level security;
grant select on public.project_candidates to authenticated;
grant select, insert, update, delete on public.project_candidates to service_role;

drop policy if exists "Authenticated users read project candidates" on public.project_candidates;
create policy "Authenticated users read project candidates"
on public.project_candidates for select to authenticated using (true);

alter table public.projects
  add column if not exists project_origin text not null default 'legacy_source_record',
  add column if not exists discovery_qualified boolean not null default false,
  add column if not exists discovery_confidence text not null default 'unknown';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'projects_project_origin_check'
      and conrelid = 'public.projects'::regclass
  ) then
    alter table public.projects add constraint projects_project_origin_check
      check (project_origin in (
        'discovered_project','public_procurement','licensed_provider',
        'user_supplied','legacy_source_record'
      ));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'projects_discovery_confidence_check'
      and conrelid = 'public.projects'::regclass
  ) then
    alter table public.projects add constraint projects_discovery_confidence_check
      check (discovery_confidence in ('high','medium','low','unknown'));
  end if;
end $$;

create index if not exists projects_discovery_qualified_idx
  on public.projects(discovery_qualified);
create index if not exists projects_project_origin_idx
  on public.projects(project_origin);

insert into public.source_registry
(source_key,source_name,jurisdiction,authority,source_type,endpoint_url,adapter_key,
 refresh_cadence,production_status,terms_reviewed,coverage_mode,country_code,source_category)
values
(
  'dallas-planning-development',
  'City of Dallas — Planning & Development GIS',
  'Dallas, TX',
  'City of Dallas Sustainable Development & Construction GIS',
  'official_public_record',
  'https://gis.dallascityhall.com/arcgis/rest/services/sdc_public/PD_SUP_Search/MapServer',
  'dallas-planning-development',
  'daily','testing',false,'project_discovery','US','planning'
),
(
  'houston-plattracker-development',
  'City of Houston — PlatTracker Development Applications',
  'Houston, TX and Houston ETJ',
  'City of Houston Planning & Development Department',
  'official_public_record',
  'https://mycity2.houstontx.gov/geoplat01/rest/services/PlatTracker/PT365_PLAT_MAPPING/MapServer/1',
  'houston-plattracker-development',
  'daily','testing',false,'project_discovery','US','planning'
),
(
  'sam-contract-opportunities',
  'SAM.gov Contract Opportunities',
  'United States',
  'U.S. General Services Administration',
  'official_public_record',
  'https://sam.gov/data-services/Contract%20Opportunities%20Public%20API',
  'sam-contract-opportunities',
  'daily','planned',false,'project_discovery','US','procurement'
),
(
  'usaspending-contract-awards',
  'USAspending Federal Contract Awards',
  'United States',
  'U.S. Department of the Treasury',
  'official_public_record',
  'https://api.usaspending.gov/',
  'usaspending',
  'daily','planned',false,'supporting_evidence','US','award'
),
(
  'canadabuys-tender-opportunities',
  'CanadaBuys Tender Opportunities',
  'Canada',
  'Government of Canada',
  'official_public_record',
  'https://canadabuys.canada.ca/en/procurement-and-contracting-data',
  'canadabuys',
  'daily','planned',false,'project_discovery','CA','procurement'
)
on conflict (source_key) do update set
  source_name=excluded.source_name,
  jurisdiction=excluded.jurisdiction,
  authority=excluded.authority,
  endpoint_url=excluded.endpoint_url,
  adapter_key=excluded.adapter_key,
  refresh_cadence=excluded.refresh_cadence,
  production_status=case
    when public.source_registry.production_status = 'live' then 'live'
    else excluded.production_status
  end,
  terms_reviewed=public.source_registry.terms_reviewed,
  coverage_mode=excluded.coverage_mode,
  country_code=excluded.country_code,
  source_category=excluded.source_category,
  updated_at=now();

create or replace view public.qualified_project_candidates as
select *
from public.project_candidates
where qualification_status = 'qualified'
  and qualification_score >= 60
  and candidate_type <> 'permit';

grant select on public.qualified_project_candidates to authenticated;
