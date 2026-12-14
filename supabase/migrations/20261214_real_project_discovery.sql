-- BuildScout real-project discovery foundation
-- Goal: permits become supporting evidence, not the primary definition of a project.
-- Safe to re-run.

alter table public.source_registry
  add column if not exists coverage_mode text not null default 'supporting_evidence'
    check (coverage_mode in ('project_discovery','supporting_evidence','project_and_evidence')),
  add column if not exists country_code text,
  add column if not exists source_category text
    check (source_category in ('planning','procurement','bid_board','award','permit','project_directory','licensed_provider','other'));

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

-- Existing permit-backed rows are retained as historical/supporting records.
-- They are explicitly marked so the product can stop treating them as equivalent
-- to discovered commercial projects.
alter table public.projects
  add column if not exists project_origin text not null default 'legacy_source_record'
    check (project_origin in (
      'discovered_project','public_procurement','licensed_provider',
      'user_supplied','legacy_source_record'
    )),
  add column if not exists discovery_qualified boolean not null default false,
  add column if not exists discovery_confidence text not null default 'unknown'
    check (discovery_confidence in ('high','medium','low','unknown'));

create index if not exists projects_discovery_qualified_idx
  on public.projects(discovery_qualified);
create index if not exists projects_project_origin_idx
  on public.projects(project_origin);

-- Approved public sources for the first real-project discovery layer.
-- These remain planned until an adapter is implemented and terms/access are verified.
insert into public.source_registry
(source_key,source_name,jurisdiction,authority,source_type,endpoint_url,adapter_key,
 refresh_cadence,production_status,terms_reviewed,coverage_mode,country_code,source_category)
values
('sam-contract-opportunities',
 'SAM.gov Contract Opportunities',
 'United States',
 'U.S. General Services Administration',
 'official_public_record',
 'https://sam.gov/data-services/Contract%20Opportunities%20Public%20API',
 'sam-contract-opportunities',
 'daily','planned',false,'project_discovery','US','procurement'),
('usaspending-contract-awards',
 'USAspending Federal Contract Awards',
 'United States',
 'U.S. Department of the Treasury',
 'official_public_record',
 'https://api.usaspending.gov/',
 'usaspending',
 'daily','planned',false,'supporting_evidence','US','award'),
('canadabuys-tender-opportunities',
 'CanadaBuys Tender Opportunities',
 'Canada',
 'Government of Canada',
 'official_public_record',
 'https://canadabuys.canada.ca/en/tender-opportunities',
 'canadabuys',
 'daily','planned',false,'project_discovery','CA','procurement')
on conflict (source_key) do update set
  source_name=excluded.source_name,
  jurisdiction=excluded.jurisdiction,
  authority=excluded.authority,
  endpoint_url=excluded.endpoint_url,
  adapter_key=excluded.adapter_key,
  refresh_cadence=excluded.refresh_cadence,
  coverage_mode=excluded.coverage_mode,
  country_code=excluded.country_code,
  source_category=excluded.source_category,
  updated_at=now();

-- Helpful view for the application: only candidates that can become real projects.
create or replace view public.qualified_project_candidates as
select *
from public.project_candidates
where qualification_status = 'qualified'
  and qualification_score >= 60
  and candidate_type <> 'permit';

grant select on public.qualified_project_candidates to authenticated;
