# Dallas Planning & Development Real-Project Discovery

BuildScout's Dallas discovery layer uses the City of Dallas Sustainable Development & Construction GIS service for Planned Developments and Special Use Permits.

The official service is explicitly designed to search SUPs, Planned Developments and related planning records. These records are treated as early project-discovery signals, not as proof that construction has started. Permit records can later be attached as supporting evidence.

## Adapter behavior

- Reads the official Dallas ArcGIS REST service.
- Preserves upstream PD/SUP identifiers and case numbers.
- Stores an authoritative record query URL.
- Captures planning metadata such as common name, specific use, zoning, status, council date, effective date, notes, resolutions and ordinances when available.
- Converts authoritative polygon geometry to an approximate WGS84 map center for project discovery.
- Writes records to project_candidates as planning_application.
- Leaves promotion behind the existing qualification gate.

## Endpoint

POST /api/sync-dallas-planning

The endpoint is protected by BUILDSCOUT_SYNC_SECRET or CRON_SECRET and does not accept caller-supplied URLs.

## Important trust rule

A Dallas planning record is an opportunity signal. It does not mean a building permit has been issued, a contractor has been selected, or plans/specifications are available. BuildScout must display those facts separately and only when supported by source evidence.

## Official source

City of Dallas Sustainable Development & Construction GIS:
https://gis.dallascityhall.com/arcgis/rest/services/sdc_public/PD_SUP_Search/MapServer
