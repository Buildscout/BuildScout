-- Houston PlatTracker development discovery source.
-- Keep disabled until the official GIS source and terms are reviewed.

insert into public.source_registry
(source_key,source_name,jurisdiction,authority,source_type,endpoint_url,adapter_key,
 refresh_cadence,production_status,terms_reviewed,coverage_mode,country_code,source_category)
values
(
  'houston-plattracker-development',
  'City of Houston — PlatTracker Development Applications',
  'Houston, TX and Houston ETJ',
  'City of Houston Planning & Development Department',
  'official_public_record',
  'https://mycity2.houstontx.gov/geoplat01/rest/services/PlatTracker/PT365_PLAT_MAPPING/MapServer/1',
  'houston-plattracker-development',
  'daily',
  'planned',
  false,
  'project_discovery',
  'US',
  'planning'
)
on conflict (source_key) do update set
  source_name=excluded.source_name,
  jurisdiction=excluded.jurisdiction,
  authority=excluded.authority,
  endpoint_url=excluded.endpoint_url,
  adapter_key=excluded.adapter_key,
  refresh_cadence=excluded.refresh_cadence,
  production_status=public.source_registry.production_status,
  terms_reviewed=public.source_registry.terms_reviewed,
  updated_at=now();
