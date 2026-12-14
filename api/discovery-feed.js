import { getSupabaseConfig } from "./_lib/supabase-rest.js";

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function int(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(parsed, max)) : fallback;
}

async function authenticate(req) {
  const header = String(req.headers?.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;

  const { url, serviceRoleKey } = getSupabaseConfig();
  const response = await fetch(url + "/auth/v1/user", {
    headers: {
      apikey: serviceRoleKey,
      Authorization: "Bearer " + token
    }
  });

  return response.ok ? response.json() : null;
}

function sourceFilter(sourceKey) {
  return sourceKey ? "eq." + sourceKey : null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  try {
    const user = await authenticate(req);
    if (!user?.id) return res.status(401).json({ error: "unauthorized" });

    const { url, serviceRoleKey } = getSupabaseConfig();
    const page = int(req.query?.page, 1, 1, 100000);
    const pageSize = int(req.query?.pageSize, 50, 1, 100);
    const offset = (page - 1) * pageSize;

    const params = new URLSearchParams({
      select: [
        "id",
        "source_id",
        "external_id",
        "candidate_type",
        "title",
        "description",
        "country_code",
        "region",
        "market",
        "street_address",
        "postal_code",
        "source_url",
        "document_url",
        "discovered_at",
        "last_seen_at",
        "qualification_status",
        "qualification_score",
        "qualification_reasons",
        "raw_payload"
      ].join(","),
      qualification_status: "eq.qualified",
      order: "qualification_score.desc,last_seen_at.desc",
      limit: String(pageSize),
      offset: String(offset)
    });

    const country = clean(req.query?.country);
    const region = clean(req.query?.region);
    const market = clean(req.query?.market);
    const type = clean(req.query?.candidateType);
    const sourceKey = clean(req.query?.sourceKey);

    if (country) params.set("country_code", "eq." + country.toUpperCase());
    if (region) params.set("region", "eq." + region);
    if (market) params.set("market", "ilike.*" + market.replace(/\*/g, "") + "*");
    if (type) params.set("candidate_type", "eq." + type);
    if (sourceKey) {
      const sourceEndpoint = new URL(url + "/rest/v1/source_registry");
      sourceEndpoint.searchParams.set("select", "id");
      sourceEndpoint.searchParams.set("source_key", "eq." + sourceKey);
      sourceEndpoint.searchParams.set("limit", "1");

      const sourceResponse = await fetch(sourceEndpoint, {
        headers: {
          apikey: serviceRoleKey,
          Authorization: "Bearer " + serviceRoleKey
        }
      });

      if (!sourceResponse.ok) {
        throw new Error("Source lookup failed: " + (await sourceResponse.text()).slice(0, 500));
      }

      const sourceRows = await sourceResponse.json();
      const sourceId = sourceRows?.[0]?.id;
      if (!sourceId) {
        return res.status(200).json({
          status: "success",
          page,
          pageSize,
          total: 0,
          filters: { country: country || null, region: region || null, market: market || null, candidateType: type || null, sourceKey },
          candidates: []
        });
      }
      params.set("source_id", "eq." + sourceId);
    }

    const response = await fetch(url + "/rest/v1/project_candidates?" + params.toString(), {
      headers: {
        apikey: serviceRoleKey,
        Authorization: "Bearer " + serviceRoleKey,
        Prefer: "count=exact"
      }
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error("Discovery feed query failed: " + body.slice(0, 1000));
    }

    const rows = await response.json();
    const range = response.headers.get("content-range") || "";
    const totalMatch = range.match(/\/(\d+|\*)$/);
    const total = totalMatch && totalMatch[1] !== "*" ? Number(totalMatch[1]) : rows.length;

    return res.status(200).json({
      status: "success",
      page,
      pageSize,
      total,
      filters: {
        country: country || null,
        region: region || null,
        market: market || null,
        candidateType: type || null,
        sourceKey: sourceKey || null
      },
      candidates: rows
    });
  } catch (error) {
    console.error("Discovery feed failed", error);
    return res.status(500).json({
      error: "discovery_feed_failed",
      message: error?.message || String(error)
    });
  }
}
