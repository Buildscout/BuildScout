# CanadaBuys Real-Project Discovery

BuildScout's first Canada-wide project-discovery adapter uses the Government of Canada's CanadaBuys tender-notice dataset.

CanadaBuys publishes machine-readable procurement datasets containing tender notices, award notices and contract history. The tender-notice dataset is the correct starting layer for construction opportunity discovery; permits remain supporting evidence rather than the definition of a project.

## What the adapter does

1. Reads the configured official CanadaBuys tender CSV.
2. Normalizes each notice into BuildScout's project_candidates model.
3. Keeps the upstream notice identifier as external_id.
4. Preserves the official notice URL when the dataset supplies one.
5. Carries forward category, organization, dates, value and procurement metadata as raw_payload.
6. Filters toward construction-related opportunities using category and project-language signals.
7. Never promotes a tender directly into projects; candidates must pass BuildScout qualification first.

## Configuration

Set:

- CANADABUYS_TENDER_CSV_URL — HTTPS URL for the official CanadaBuys tender-notice CSV.
- BUILDSCOUT_SYNC_SECRET or CRON_SECRET — required for the sync endpoint.

The source remains disabled until the official CSV URL is configured and the source record is moved from planned to testing or live after access/terms review.

## Endpoint

POST /api/sync-canadabuys

The endpoint is intentionally protected like the existing SAM sync. It does not accept arbitrary URLs from callers, which avoids turning the sync route into an SSRF proxy.

## Quality gate

A CanadaBuys row is only a candidate when it has:

- a real upstream notice identifier;
- a title;
- a Canadian source;
- an official source URL or canonical CanadaBuys notice URL;
- construction-related evidence.

The candidate still must reach BuildScout's existing qualification threshold before it can become a project.

## Source

Government of Canada / CanadaBuys:
https://canadabuys.canada.ca/en/procurement-and-contracting-data
