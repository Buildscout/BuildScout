import { upsertProjectCandidates } from "./project-discovery.js";

export const DALLAS_PLANNING_SOURCE = {
  key: "dallas-planning-development",
  name: "City of Dallas — Planning & Development GIS",
  authority: "City of Dallas Sustainable Development & Construction GIS",
  jurisdiction: "Dallas, TX",
  baseUrl: "https://gis.dallascityhall.com/arcgis/rest/services/sdc_public/PD_SUP_Search/MapServer"
};

const LAYERS = [
  { id: 1, key: "planned-development", name: "Planned Developments", recordIdFields: ["PD_NUM", "CASE_NUMBER", "OBJECTID"] },
  { id: 0, key: "special-use-permit", name: "Special Use Permits", recordIdFields: ["SUP_NUM", "CASE_NUMBER", "OBJECTID"] }
];

function clean(value) { return String(value == null ? "" : value).trim(); }

function first(record, keys) {
  for (const key of keys) {
    const value = clean(record?.[key]);
    if (value) return value;
  }
  return "";
}

function centroidFromGeometry(geometry) {
  const rings = Array.isArray(geometry?.rings) ? geometry.rings : [];
  const points = rings.flat().filter(point =>
    Array.isArray(point) &&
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

function recordUrl(layerId, objectId) {
  const url = DALLAS_PLANNING_SOURCE.baseUrl + "/" + layerId + "/query";
  const params = new URLSearchParams({
    where: "OBJECTID=" + String(objectId),
    outFields: "*",
    returnGeometry: "false",
    f: "pjson"
  });
  return url + "?" + params.toString();
}

function normalizeRecord(layer, record, checkedAt) {
  const objectId = first(record, ["OBJECTID"]);
  const externalId = first(record, layer.recordIdFields);
  if (!objectId || !externalId) return null;

  const location = centroidFromGeometry(record.__geometry);
  const isPd = layer.id === 1;
  const name = isPd
    ? first(record, ["COMMON_NAME"]) || ("Planned Development " + externalId)
    : first(record, ["SPECIFICUSE"]) || ("Special Use Permit " + externalId);

  const title = isPd
    ? "Dallas Planned Development: " + name
    : "Dallas Special Use Permit: " + name;

  const descriptionParts = [
    layer.name,
    first(record, ["CASE_NUMBER"]) ? "Case " + first(record, ["CASE_NUMBER"]) : "",
    first(record, ["LONG_ZONE_DIST"]) ? first(record, ["LONG_ZONE_DIST"]) : "",
    first(record, ["NOTES"]) ? first(record, ["NOTES"]) : "",
    first(record, ["STATUS"]) ? "Status: " + first(record, ["STATUS"]) : "",
    first(record, ["SPECIFICUSE"]) && !isPd ? "Specific use: " + first(record, ["SPECIFICUSE"]) : ""
  ].filter(Boolean);

  return {
    source_id: null,
    external_id: layer.key + ":" + externalId,
    candidate_type: "planning_application",
    title,
    description: descriptionParts.join(" | ") || "Dallas planning and development record",
    country_code: "US",
    region: "TX",
    market: "Dallas",
    street_address: null,
    postal_code: null,
    source_url: recordUrl(layer.id, objectId),
    document_url: null,
    discovered_at: checkedAt,
    last_seen_at: checkedAt,
    raw_payload: {
      sourceLayer: layer.name,
      layerId: layer.id,
      objectId,
      externalId,
      pdNumber: first(record, ["PD_NUM"]),
      supNumber: first(record, ["SUP_NUM"]),
      caseNumber: first(record, ["CASE_NUMBER"]),
      commonName: first(record, ["COMMON_NAME"]),
      specificUse: first(record, ["SPECIFICUSE"]),
      zoningDistrict: first(record, ["LONG_ZONE_DIST", "ZONE_DIST"]),
      status: first(record, ["STATUS"]),
      posted: first(record, ["POSTED"]),
      councilDate: first(record, ["COUNCIL_DATE"]),
      effectiveDate: first(record, ["EFFECTIVEDATE"]),
      notes: first(record, ["NOTES"]),
      resolutionNumber: first(record, ["RES_NUM"]),
      ordinanceNumber: first(record, ["ORD_NUM"]),
      latitude: location.latitude,
      longitude: location.longitude,
      authoritativeLayerUrl: DALLAS_PLANNING_SOURCE.baseUrl + "/" + layer.id
    }
  };
}

async function fetchLayer(layer, { maxRecords, pageSize }) {
  const records = [];
  const safeSize = Math.max(25, Math.min(Number(pageSize) || 500, 2000));

  for (let offset = 0; offset < maxRecords; offset += safeSize) {
    const params = new URLSearchParams({
      where: "1=1",
      outFields: "*",
      returnGeometry: "true",
      outSR: "4326",
      f: "json",
      resultOffset: String(offset),
      resultRecordCount: String(Math.min(safeSize, maxRecords - offset)),
      orderByFields: "OBJECTID DESC"
    });

    const response = await fetch(
      DALLAS_PLANNING_SOURCE.baseUrl + "/" + layer.id + "/query?" + params.toString(),
      { headers: { Accept: "application/json", "User-Agent": "BuildScout/1.0" } }
    );

    if (!response.ok) {
      const body = await response.text();
      throw new Error("Dallas planning layer HTTP " + response.status + ": " + body.slice(0, 500));
    }

    const payload = await response.json();
    const features = Array.isArray(payload?.features) ? payload.features : [];

    for (const feature of features) {
      records.push({ ...(feature?.attributes || {}), __geometry: feature?.geometry || null });
    }

    if (features.length < Math.min(safeSize, maxRecords - offset)) break;
  }

  return records;
}

export async function fetchDallasPlanningCandidates({ maxRecords = 5000, pageSize = 500 } = {}) {
  const max = Math.max(1, Math.min(Number(maxRecords) || 5000, 20000));
  const checkedAt = new Date().toISOString();
  const candidates = [];
  const seen = new Set();
  let fetched = 0;

  for (const layer of LAYERS) {
    const records = await fetchLayer(layer, { maxRecords: Math.min(max, 10000), pageSize });
    fetched += records.length;

    for (const record of records) {
      const candidate = normalizeRecord(layer, record, checkedAt);
      if (!candidate || seen.has(candidate.external_id)) continue;
      seen.add(candidate.external_id);
      candidates.push(candidate);
      if (candidates.length >= max) break;
    }

    if (candidates.length >= max) break;
  }

  return { source: DALLAS_PLANNING_SOURCE, checkedAt, fetched, eligible: candidates.length, candidates };
}

export async function ingestDallasPlanningCandidates(options = {}) {
  const { sourceId, ...fetchOptions } = options;
  const report = await fetchDallasPlanningCandidates(fetchOptions);
  const persisted = await upsertProjectCandidates(
    report.candidates.map(candidate => ({ ...candidate, source_id: sourceId || null }))
  );
  return { ...report, persisted };
}
