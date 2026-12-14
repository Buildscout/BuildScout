-- Dallas Planning & Development GIS discovery source.
-- Keep disabled until the authoritative ArcGIS service has been reviewed.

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
