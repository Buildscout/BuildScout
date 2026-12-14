import { upsertProjectCandidates } from "./project-discovery.js";

export const SAM_SOURCE = {
  key: "sam-contract-opportunities",
  name: "SAM.gov Contract Opportunities"
};

const API_URL = "https://api.sam.gov/opportunities/v2/search";
const CONSTRUCTION_NAICS = ["236", "237", "238"];
const MAX_LIMIT = 1000;

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function mmddyyyy(date) {
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${mm}/${dd}/${date.getUTCFullYear()}`;
}

function dateWindow(days) {
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400000);
  return { from: mmddyyyy(from), to: mmddyyyy(to) };
}

function placeOfPerformance(opportunity) {
  const pop = opportunity?.placeOfPerformance || {};
  const city = pop.city || {};
  const state = pop.state || {};
  const country = pop.country || {};
  return {
    street: clean(pop.streetAddress),
    city: clean(city.name || pop.city),
    state: clean(state.code || state.name || pop.state),
    zip: clean(pop.zip),
    country: clean(country.code || country.name || pop.country)
  };
}

function isUsConstructionOpportunity(opportunity) {
  const pop = placeOfPerformance(opportunity);
  const title = clean(opportunity?.title);
  const description = clean(opportunity?.description);
  const ncode = clean(opportunity?.naicsCode || opportunity?.naics);
  const haystack = `${title} ${description}`.toLowerCase();

  return (
    /^US$/i.test(pop.country || "US") ||
    !pop.country
  ) && (
    CONSTRUCTION_NAICS.some(prefix => ncode.startsWith(prefix)) ||
    /construction|renovation|renovate|building|facility|roof|bridge|road|civil works|repair|replacement|modernization/i.test(haystack)
  );
}

function normalizeOpportunity(opportunity) {
  const noticeId = clean(opportunity?.noticeId);
  const title = clean(opportunity?.title) || "Untitled federal construction opportunity";
  const pop = placeOfPerformance(opportunity);
  const solicitation = clean(opportunity?.solicitationNumber);
  const noticeType = clean(opportunity?.type || opportunity?.baseType);

  const externalId = noticeId || solicitation;
  if (!externalId) return null;

  return {
    external_id: externalId,
    candidate_type: noticeType.toLowerCase().includes("award")
      ? "award_notice"
      : "procurement",
    title,
    description: clean(opportunity?.description) || null,
    country_code: pop.country || "US",
    region: pop.state || null,
    market: pop.city || null,
    street_address: pop.street || null,
    postal_code: pop.zip || null,
    source_url: `https://sam.gov/opp/${encodeURIComponent(noticeId)}/view`,
    document_url: null,
    raw_payload: {
      noticeId,
      solicitationNumber: solicitation || null,
      noticeType: noticeType || null,
      postedDate: opportunity?.postedDate || null,
      responseDeadLine: opportunity?.responseDeadLine || null,
      archiveDate: opportunity?.archiveDate || null,
      active: opportunity?.active ?? null,
      naicsCode: opportunity?.naicsCode || opportunity?.naics || null,
      classificationCode: opportunity?.classificationCode || opportunity?.ccode || null,
      department: opportunity?.department || null,
      subTier: opportunity?.subTier || null,
      office: opportunity?.office || null,
      fullParentPathName: opportunity?.fullParentPathName || null,
      placeOfPerformance: pop,
      resourceLinks: Array.isArray(opportunity?.resourceLinks) ? opportunity.resourceLinks : [],
      additionalInfoLink: opportunity?.additionalInfoLink || null
    }
  };
}

async function fetchPage({ apiKey, postedFrom, postedTo, ncode, limit, offset }) {
  const url = new URL(API_URL);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("postedFrom", postedFrom);
  url.searchParams.set("postedTo", postedTo);
  url.searchParams.set("ncode", ncode);
  url.searchParams.set("limit", String(Math.min(limit, MAX_LIMIT)));
  url.searchParams.set("offset", String(offset));
  url.searchParams.set("ptype", "o,k,p,r,s");

  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "BuildScout/1.0" }
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`SAM API HTTP ${response.status}: ${body.slice(0, 500)}`);
  }

  return response.json();
}

export async function fetchSamConstructionOpportunities({
  apiKey = process.env.SAM_API_KEY,
  days = 14,
  maxRecords = 1000,
  pageSize = 1000
} = {}) {
  if (!clean(apiKey)) {
    throw new Error("SAM_API_KEY is not configured.");
  }

  const window = dateWindow(Math.max(1, Math.min(Number(days) || 14, 365)));
  const limit = Math.max(1, Math.min(Number(pageSize) || 1000, MAX_LIMIT));
  const max = Math.max(1, Math.min(Number(maxRecords) || 1000, 5000));

  const byNoticeId = new Map();
  let fetched = 0;

  for (const ncode of CONSTRUCTION_NAICS) {
    for (let offset = 0; offset < max; offset += limit) {
      const page = await fetchPage({
        apiKey,
        postedFrom: window.from,
        postedTo: window.to,
        ncode,
        limit: Math.min(limit, max - offset),
        offset
      });

      const rows = Array.isArray(page?.opportunitiesData) ? page.opportunitiesData : [];
      fetched += rows.length;

      for (const opportunity of rows) {
        if (!isUsConstructionOpportunity(opportunity)) continue;
        const normalized = normalizeOpportunity(opportunity);
        if (!normalized) continue;
        byNoticeId.set(normalized.external_id, normalized);
      }

      if (!rows.length || rows.length < limit) break;
      if (Number(page?.totalRecords || 0) <= offset + rows.length) break;
    }
  }

  return {
    source: SAM_SOURCE,
    dateFrom: window.from,
    dateTo: window.to,
    fetched,
    eligible: byNoticeId.size,
    candidates: [...byNoticeId.values()].slice(0, max)
  };
}

export async function ingestSamConstructionOpportunities(options = {}) {
  const { sourceId, ...fetchOptions } = options;
  const report = await fetchSamConstructionOpportunities(fetchOptions);
  const persisted = await upsertProjectCandidates(
    report.candidates.map(candidate => ({
      ...candidate,
      source_id: sourceId || null
    }))
  );

  return { ...report, persisted };
}
