import { upsertProjectCandidates } from "./project-discovery.js";

export const CANADABUYS_SOURCE = {
  key: "canadabuys-tender-opportunities",
  name: "CanadaBuys Tender Opportunities"
};

const DEFAULT_DATASET_PAGE =
  "https://open.canada.ca/data/en/dataset/6abd20d4-7a1c-4b38-baa2-9525d0bb2fd2";

const CONSTRUCTION_TERMS =
  /\b(construction|renovation|renovate|building|facility|roof|bridge|road|highway|civil|infrastructure|watermain|sewer|mechanical|electrical|hvac|plumbing|demolition|fit[- ]?out|expansion|addition|campus|warehouse|hangar|airport|terminal|station|housing|residential|commercial|industrial)\b/i;

const NON_CONSTRUCTION_TERMS =
  /\b(software|saas|consulting|legal services|staff augmentation|translation|training|advertising|marketing|insurance|banking|audit|recruitment)\b/i;

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function normalizeHeader(value) {
  return clean(value)
    .replace(/^\uFEFF/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (quoted) {
      if (char === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  row.push(field);
  if (row.some(value => clean(value))) rows.push(row);

  if (!rows.length) return [];

  const headers = rows.shift().map(normalizeHeader);
  return rows.map(values => {
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = clean(values[index]);
    });
    return record;
  });
}

function first(record, aliases) {
  for (const alias of aliases) {
    const value = clean(record[normalizeHeader(alias)]);
    if (value) return value;
  }
  return "";
}

function isConstruction(record) {
  const title = first(record, [
    "title",
    "tender_title",
    "notice_title",
    "procurement_title",
    "opportunity_title"
  ]);
  const description = first(record, [
    "description",
    "tender_description",
    "notice_description",
    "procurement_description"
  ]);
  const category = first(record, [
    "category",
    "categories",
    "notice_category",
    "procurement_category"
  ]);

  const haystack = title + " " + description + " " + category;
  if (/construction/i.test(category)) return true;
  if (CONSTRUCTION_TERMS.test(haystack)) {
    return !NON_CONSTRUCTION_TERMS.test(haystack) ||
      /construction|renovation|building|facility|infrastructure/i.test(haystack);
  }
  return false;
}

function noticeUrl(record, externalId) {
  const explicit = first(record, [
    "notice_url",
    "tender_url",
    "opportunity_url",
    "url",
    "link"
  ]);
  if (explicit) return explicit;

  return externalId
    ? "https://canadabuys.canada.ca/en/tender-opportunities/" + encodeURIComponent(externalId)
    : "https://canadabuys.canada.ca/en/tender-opportunities";
}

function normalizeTender(record) {
  if (!isConstruction(record)) return null;

  const externalId = first(record, [
    "notice_id",
    "tender_notice_id",
    "solicitation_number",
    "tender_number",
    "reference_number",
    "notice_number",
    "id"
  ]);

  const title = first(record, [
    "title",
    "tender_title",
    "notice_title",
    "procurement_title",
    "opportunity_title"
  ]);

  if (!externalId || !title) return null;

  const description = first(record, [
    "description",
    "tender_description",
    "notice_description",
    "procurement_description"
  ]);

  const province = first(record, [
    "province",
    "province_code",
    "state",
    "region",
    "territory"
  ]);

  const city = first(record, [
    "city",
    "municipality",
    "locality",
    "place"
  ]);

  const address = first(record, [
    "street_address",
    "address",
    "location",
    "work_location"
  ]);

  const postalCode = first(record, [
    "postal_code",
    "postalcode",
    "zip_code"
  ]);

  const sourceUrl = noticeUrl(record, externalId);

  return {
    external_id: externalId,
    candidate_type: "procurement",
    title,
    description: description || null,
    country_code: "CA",
    region: province || null,
    market: city || null,
    street_address: address || null,
    postal_code: postalCode || null,
    source_url: sourceUrl,
    document_url: first(record, [
      "document_url",
      "documents_url",
      "attachment_url",
      "bid_document_url",
      "solicitation_document_url"
    ]) || null,
    raw_payload: {
      category: first(record, ["category", "categories", "notice_category"]),
      organization: first(record, ["organization", "department", "buyer", "contracting_entity"]),
      openDate: first(record, ["open_date", "posted_date", "publication_date", "notice_date"]),
      closingDate: first(record, ["closing_date", "tender_closing_date", "bid_closing_date"]),
      amendmentDate: first(record, ["amendment_date", "last_modified", "updated_date"]),
      estimatedValue: first(record, ["estimated_value", "contract_value", "tender_value"]),
      procurementMethod: first(record, ["procurement_method", "tender_type", "notice_type"]),
      sourceDataset: DEFAULT_DATASET_PAGE
    }
  };
}

async function fetchCsv(csvUrl = process.env.CANADABUYS_TENDER_CSV_URL) {
  if (!clean(csvUrl)) {
    throw new Error("CANADABUYS_TENDER_CSV_URL is not configured.");
  }

  const url = new URL(csvUrl);
  if (url.protocol !== "https:") {
    throw new Error("CANADABUYS_TENDER_CSV_URL must use HTTPS.");
  }

  const response = await fetch(url, {
    headers: {
      Accept: "text/csv,text/plain;q=0.9,*/*;q=0.8",
      "User-Agent": "BuildScout/1.0"
    }
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error("CanadaBuys CSV HTTP " + response.status + ": " + body.slice(0, 500));
  }

  return response.text();
}

export async function fetchCanadaBuysConstructionTenders({
  csvUrl,
  maxRecords = 5000
} = {}) {
  const text = await fetchCsv(csvUrl);
  const rows = parseCsv(text);
  const candidates = [];
  const seen = new Set();
  const max = Math.max(1, Math.min(Number(maxRecords) || 5000, 20000));

  for (const row of rows) {
    const candidate = normalizeTender(row);
    if (!candidate || seen.has(candidate.external_id)) continue;
    seen.add(candidate.external_id);
    candidates.push(candidate);
    if (candidates.length >= max) break;
  }

  return {
    source: CANADABUYS_SOURCE,
    datasetUrl: DEFAULT_DATASET_PAGE,
    rowsRead: rows.length,
    eligible: candidates.length,
    candidates
  };
}

export async function ingestCanadaBuysConstructionTenders(options = {}) {
  const { sourceId, ...fetchOptions } = options;
  const report = await fetchCanadaBuysConstructionTenders(fetchOptions);
  const persisted = await upsertProjectCandidates(
    report.candidates.map(candidate => ({
      ...candidate,
      source_id: sourceId || null
    }))
  );

  return { ...report, persisted };
}
