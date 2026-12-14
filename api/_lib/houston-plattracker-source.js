import { upsertProjectCandidates } from "./project-discovery.js";

export const HOUSTON_PLATTRACKER_SOURCE = {
  key: "houston-plattracker-development",
  name: "City of Houston — PlatTracker Development Applications",
  authority: "City of Houston Planning & Development Department",
  jurisdiction: "Houston, TX and Houston ETJ",
  baseUrl: "https://mycity2.houstontx.gov/geoplat01/rest/services/PlatTracker/PT365_PLAT_MAPPING/MapServer/1",
  portalUrl: "https://www.houstontx.gov/planning/commissions/dev-reports"
};

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function centroidFromGeometry(geometry) {
  const rings = Array.isArray(geometry?.rings) ? geometry.rings : [];
  const points = rings.flat().filter(
    point => Array.isArray(point) &&
      Number.isFinite(Number(point[0])) &&
      Number.isFinite(Number(point[1]))
  );

  if (!points.length) return { latitude: null, longitude: null };

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, Number(x));
    maxX = Math.max(maxX, Number(x));
    minY = Math.min(minY, Number(y));
    maxY = Math.max(maxY, Number(y));
  }

  return {
    longitude: Number(((minX + maxX) / 2).toFixed(7)),
    latitude: Number(((minY + maxY) / 2).toFixed(7))
  };
}

function queryUrl(objectId) {
  const params = new URLSearchParams({
    where: "OBJECTID=" + String(objectId),
    outFields: "*",
    returnGeometry: "false",
    f: "pjson"
  });
  return HOUSTON_PLATTRACKER_SOURCE.baseUrl + "/query?" + params.toString();
}

function normalizeFeature(feature, checkedAt) {
  const attributes = feature?.attributes || {};
  const objectId = clean(attributes.OBJECTID);
  const appNo = clean(attributes.AppNo);
  const subdivision = clean(attributes.SubdivisionName);
  const suffix = clean(attributes.SubdivisionNameSuffix);
  const appCode = clean(attributes.AppCode);
  const status = clean(attributes.AppStatus);

  if (!objectId || !appNo || !subdivision) return null;

  const location = centroidFromGeometry(feature?.geometry);
  const displayName = [subdivision, suffix].filter(Boolean).join(" ");

  return {
    external_id: "houston-plat:" + appNo,
    candidate_type: "planning_application",
    title: "Houston development: " + displayName,
    description: [
      "City of Houston PlatTracker development application",
      "Application " + appNo,
      appCode ? "Type " + appCode : "",
      status ? "Status: " + status : "",
      attributes.ReviewCycle ? "Review cycle: " + clean(attributes.ReviewCycle) : "",
      attributes.LotCount != null ? "Lots: " + clean(attributes.LotCount) : "",
      attributes.ReserveCount != null ? "Reserves: " + clean(attributes.ReserveCount) : ""
    ].filter(Boolean).join(" | "),
    country_code: "US",
    region: "TX",
    market: "Houston",
    street_address: null,
    postal_code: null,
    source_url: queryUrl(objectId),
    document_url: null,
    discovered_at: checkedAt,
    last_seen_at: checkedAt,
    raw_payload: {
      objectId,
      appId: attributes.AppId ?? null,
      appNo,
      reviewCycle: attributes.ReviewCycle ?? null,
      appCode,
      appStatus: status,
      subdivisionName: subdivision,
      subdivisionSectionNo: attributes.SubdivisionSectionNo ?? null,
      subdivisionNameSuffix: suffix || null,
      planningCommissionDate: attributes.PCDate ?? null,
      lotCount: attributes.LotCount ?? null,
      reserveCount: attributes.ReserveCount ?? null,
      reserveSize: attributes.ReserveSize ?? null,
      recordationStatus: attributes.RecordationStatus ?? null,
      applicationSubmitDate: attributes.AppSubmitDate ?? null,
      recordationRegistryUploaded: attributes.RecordationRegistryUploaded ?? null,
      uploadDate: attributes.UploadDate ?? null,
      importDate: attributes.ImportDate ?? null,
      timestamp: attributes.TimeStamp ?? null,
      latitude: location.latitude,
      longitude: location.longitude,
      authoritativeLayerUrl: HOUSTON_PLATTRACKER_SOURCE.baseUrl
    }
  };
}

export async function fetchHoustonPlatTrackerCandidates({
  maxRecords = 5000,
  pageSize = 1000
} = {}) {
  const max = Math.max(1, Math.min(Number(maxRecords) || 5000, 20000));
  const size = Math.max(25, Math.min(Number(pageSize) || 1000, 2000));
  const checkedAt = new Date().toISOString();
  const candidates = [];
  const seen = new Set();

  for (let offset = 0; offset < max; offset += size) {
    const take = Math.min(size, max - offset);
    const params = new URLSearchParams({
      where: "1=1",
      outFields: "*",
      returnGeometry: "true",
      outSR: "4326",
      f: "json",
      resultOffset: String(offset),
      resultRecordCount: String(take),
      orderByFields: "OBJECTID DESC"
    });

    const response = await fetch(
      HOUSTON_PLATTRACKER_SOURCE.baseUrl + "/query?" + params.toString(),
      { headers: { Accept: "application/json", "User-Agent": "BuildScout/1.0" } }
    );

    if (!response.ok) {
      const body = await response.text();
      throw new Error("Houston PlatTracker HTTP " + response.status + ": " + body.slice(0, 500));
    }

    const payload = await response.json();
    const features = Array.isArray(payload?.features) ? payload.features : [];

    for (const feature of features) {
      const candidate = normalizeFeature(feature, checkedAt);
      if (!candidate || seen.has(candidate.external_id)) continue;
      seen.add(candidate.external_id);
      candidates.push(candidate);
    }

    if (features.length < take) break;
  }

  return {
    source: HOUSTON_PLATTRACKER_SOURCE,
    checkedAt,
    fetched: candidates.length,
    eligible: candidates.length,
    candidates
  };
}

export async function ingestHoustonPlatTrackerCandidates(options = {}) {
  const { sourceId, ...fetchOptions } = options;
  const report = await fetchHoustonPlatTrackerCandidates(fetchOptions);
  const persisted = await upsertProjectCandidates(
    report.candidates.map(candidate => ({ ...candidate, source_id: sourceId || null }))
  );
  return { ...report, persisted };
}
