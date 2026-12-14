-- CanadaBuys real-project discovery adapter registration.
-- Keep disabled until the official CSV URL and terms/access review are complete.

insert into public.source_registry
(source_key,source_name,jurisdiction,authority,source_type,endpoint_url,adapter_key,
 refresh_cadence,production_status,terms_reviewed,coverage_mode,country_code,source_category)
values
(
  'canadabuys-tender-opportunities',
  'CanadaBuys Tender Opportunities',
  'Canada',
  'Government of Canada',
  'official_public_record',
  'https://canadabuys.canada.ca/en/procurement-and-contracting-data',
  'canadabuys',
  'daily',
  'planned',
  false,
  'project_discovery',
  'CA',
  'procurement'
)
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
