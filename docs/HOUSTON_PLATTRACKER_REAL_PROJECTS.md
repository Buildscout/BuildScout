# Houston PlatTracker Real-Project Discovery

BuildScout uses the City of Houston PlatTracker Applications by Type layer as a project-discovery source.

The City says PlatTracker allows the public to follow land-development proposals and that the Planning Commission's plat reports contain locational, plat and applicant information. The public GIS layer exposes application number, review cycle, application type, status, subdivision name, lot/reserve counts and geometry.

BuildScout stores these as planning_application candidates rather than completed construction projects. Permits can later be attached as supporting evidence, while plans/specifications, ownership, developer and contractor data must be separately verified.

## Endpoint

POST /api/sync-houston-plattracker

Protected by BUILDSCOUT_SYNC_SECRET or CRON_SECRET.

## Source

City of Houston PlatTracker Applications by Type:
https://mycity2.houstontx.gov/geoplat01/rest/services/PlatTracker/PT365_PLAT_MAPPING/MapServer/1

Official Planning & Development information:
https://www.houstontx.gov/planning/commissions/dev-reports
