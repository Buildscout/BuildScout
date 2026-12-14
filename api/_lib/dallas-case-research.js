const OFFICIAL_HOSTS = [
  "dallascityhall.com",
  "dallas.gov",
  "aca-prod.accela.com"
];

function clean(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
}

function stripHtml(value) {
  return clean(String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">"));
}

function absoluteUrl(url, base) {
  try { return new URL(url, base).toString(); } catch { return ""; }
}

function isOfficial(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return OFFICIAL_HOSTS.some(allowed => host === allowed || host.endsWith("." + allowed));
  } catch { return false; }
}



async function fetchDallasParcelAddress(latitude, longitude) {
  if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) return null;

  const params = new URLSearchParams({
    f: "pjson",
    where: "1=1",
    outFields: "ST_NUM,ST_NAME,ST_TYPE,ST_DIR,CITY,TAXPAZIP,PROPNAM",
    returnGeometry: "false",
    resultRecordCount: "5",
    geometry: JSON.stringify({
      x: Number(longitude),
      y: Number(latitude),
      spatialReference: { wkid: 4326 }
    }),
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects"
  });

  const url = "https://gis.dallascityhall.com/arcgis/rest/services/Basemap/DallasTaxParcels/FeatureServer/0/query?" + params.toString();
  const body = await fetchText(url, { accept: "application/json,*/*", timeoutMs: 10000 });
  if (!body) return null;

  try {
    const json = JSON.parse(body);
    const attributes = json?.features?.[0]?.attributes;
    if (!attributes) return null;

    const parts = [
      clean(attributes.ST_NUM),
      clean(attributes.ST_DIR),
      clean(attributes.ST_NAME),
      clean(attributes.ST_TYPE)
    ].filter(Boolean);

    if (!parts.length) return null;

    const address = parts.join(" ") + ", " +
      clean(attributes.CITY || "Dallas") + ", TX " +
      clean(attributes.TAXPAZIP);

    return {
      address: clean(address).replace(/,\s*$/, ""),
      propertyName: clean(attributes.PROPNAM) || null,
      sourceUrl: url
    };
  } catch {
    return null;
  }
}

async function fetchText(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 8000);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: options.accept || "text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent": "BuildScout/1.0 (public project research)"
      },
      signal: controller.signal
    });
    if (!response.ok) return "";
    return await response.text();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function searchResults(html) {
  const results = [];
  const linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkRe.exec(html)) && results.length < 20) {
    const url = stripHtml(match[1]);
    const title = stripHtml(match[2]);
    if (!url || !title || !isOfficial(url)) continue;
    if (/dallascityhall\.com|cityofdallas\.legistar\.com/i.test(url)) {
      results.push({ title, url, snippet: "" });
    }
  }
  return results;
}

function rssResults(xml) {
  const results = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRe.exec(xml)) && results.length < 8) {
    const item = match[1];
    const title = clean((item.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
    const link = clean((item.match(/<link>([\s\S]*?)<\/link>/i) || [])[1]);
    const description = clean((item.match(/<description>([\s\S]*?)<\/description>/i) || [])[1]);
    if (link && title) results.push({ title: stripHtml(title), url: link, snippet: stripHtml(description) });
  }
  return results;
}

function extractCase(text, caseNumber) {
  const source = clean(text);
  const needle = String(caseNumber || "").trim();
  if (!needle) return null;
  const index = source.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return null;

  const window = source.slice(Math.max(0, index - 250), Math.min(source.length, index + 5000));
  const pick = (label) => {
    const re = new RegExp(label + "\\s*:\\s*(.*?)(?=\\s+(?:Project Name|Date|Expiration|Record Type|Status|Address|Description)\\s*:|$)", "i");
    const m = window.match(re);
    return clean(m?.[1] || "");
  };

  const address = pick("Address");
  const projectName = pick("Project Name");
  const status = pick("Status");
  const description = pick("Description");

  return {
    caseNumber: needle,
    address: address || null,
    projectName: projectName || null,
    status: status || null,
    description: description || null,
    matchedText: window.slice(0, 2500)
  };
}

function documentationUrl(html, baseUrl, caseNumber) {
  const re = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = re.exec(html))) {
    const label = stripHtml(match[2]);
    if (/documentation/i.test(label) && (!caseNumber || label.includes(caseNumber))) {
      const url = absoluteUrl(match[1], baseUrl);
      if (url && isOfficial(url)) return url;
    }
  }
  return null;
}

function parsePostalCode(address) {
  const match = String(address || "").match(/\b(\d{5})(?:-\d{4})?\b/);
  return match ? match[1] : null;
}

function hasUsefulProjectLanguage(text) {
  return /\b(new development|new construction|redevelopment|mixed[- ]use development|residential development|commercial development|multifamily|apartments?|single family residences?|hotel|hospital|school|campus|warehouse|distribution|industrial|office tower|data center|manufacturing|site plan|development plan)\b/i.test(text || "");
}

function looksLikeZoningOnlyChange(text) {
  return /\b(text amendment|parking requirements? only|sign regulations?|setback (?:change|amendment)|no change to (?:site plan|landscaping|parking|signs)|development code amendment)\b/i.test(text || "");
}

export async function researchDallasCase(caseNumber, location = {}) {
  const needle = clean(caseNumber);
  if (!needle) return null;

  const queries = [
    '"' + needle + '" site:dallascityhall.com',
    '"' + needle + '" "Address" "Description" site:dallascityhall.com'
  ];

  const results = [];
  for (const query of queries) {
    const rssUrl = "https://www.bing.com/search?format=rss&q=" + encodeURIComponent(query);
    const xml = await fetchText(rssUrl, { accept: "application/rss+xml,application/xml,text/xml,*/*" });
    for (const result of rssResults(xml)) {
      if (isOfficial(result.url)) results.push({ ...result, query });
    }

    const htmlUrl = "https://www.bing.com/search?q=" + encodeURIComponent(query);
    const html = await fetchText(htmlUrl, { accept: "text/html,*/*" });
    for (const result of searchResults(html)) {
      results.push({ ...result, query });
    }
  }

  const seen = new Set();
  for (const result of results) {
    if (seen.has(result.url)) continue;
    seen.add(result.url);

    const html = await fetchText(result.url);
    const parsed = extractCase(html, needle) || extractCase(result.snippet, needle);
    if (!parsed || !parsed.address) continue;

    const sourceText = [parsed.projectName, parsed.description, parsed.address].filter(Boolean).join(" ");
    const docUrl = documentationUrl(html, result.url, needle);
    const useful = Boolean(parsed.address && (hasUsefulProjectLanguage(sourceText) || docUrl));

    return {
      ...parsed,
      sourceUrl: result.url,
      documentationUrl: docUrl,
      official: true,
      usefulProjectSignal: useful,
      zoningOnlyChange: looksLikeZoningOnlyChange(sourceText),
      query: result.query
    };
  }

  const parcel = await fetchDallasParcelAddress(location.latitude, location.longitude);
  if (parcel?.address) {
    return {
      caseNumber: needle,
      address: parcel.address,
      projectName: null,
      status: null,
      description: null,
      sourceUrl: parcel.sourceUrl,
      documentationUrl: null,
      official: true,
      usefulProjectSignal: false,
      zoningOnlyChange: false,
      query: "Dallas official parcel lookup"
    };
  }

  return null;
}

export function researchToFields(research) {
  if (!research) return {};
  return {
    street_address: research.address || null,
    postal_code: parsePostalCode(research.address),
    document_url: research.documentationUrl || null,
    research_source_url: research.sourceUrl || null,
    research_project_name: research.projectName || null,
    research_status: research.status || null,
    research_description: research.description || null,
    useful_project_signal: research.usefulProjectSignal === true,
    zoning_only_change: research.zoningOnlyChange === true
  };
}
