# Qualified Project Discovery Feed

BuildScout now exposes a single authenticated feed for candidates that have passed the project qualification gate.

## Endpoint

GET /api/discovery-feed

Required:
- Authorization: Bearer <authenticated BuildScout session token>

Optional:
- page
- pageSize (1–100)
- country
- region
- market
- candidateType
- sourceKey

## Contract

Only rows with `qualification_status=qualified` are returned.

Each row retains:
- upstream source identity
- upstream external ID
- official source URL
- document URL when available
- title and description
- market/location
- qualification score and reasons
- raw source metadata
- first/last observed timestamps

## Product rule

This feed is the bridge between source adapters and the customer-facing project discovery experience.

Permits are not promoted simply because they exist. A project must pass the qualification gate first. Source records remain evidence and provenance.

The next UI layer can consume this feed to provide a North America-wide discovery experience without coupling the customer interface to individual municipal adapters.
