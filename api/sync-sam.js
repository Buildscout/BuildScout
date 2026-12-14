import { getSupabaseConfig } from "./_lib/supabase-rest.js";
import { ingestSamConstructionOpportunities, SAM_SOURCE } from "./_lib/sam-source.js";

function bearer(req) {
  const header = String(req.headers?.authorization || "");
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

function authorized(req) {
  const token = bearer(req);
  const allowed = [process.env.CRON_SECRET, process.env.BUILDSCOUT_SYNC_SECRET].filter(Boolean);
  return allowed.length > 0 && allowed.includes(token);
}

function numberParam(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(Math.floor(parsed), max));
}

async function sourceRecord() {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const endpoint = new URL(`${url}/rest/v1/source_registry`);
  endpoint.searchParams.set("select", "id,source_key,source_name,production_status,coverage_mode");
  endpoint.searchParams.set("source_key", `eq.${SAM_SOURCE.key}`);
  endpoint.searchParams.set("limit", "1");

  const response = await fetch(endpoint, {
    headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` }
  });
  if (!response.ok) throw new Error(await response.text());

  const rows = await response.json();
  return rows?.[0] || null;
}

export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  res.setHeader("Cache-Control", "no-store");

  if (!authorized(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }

  try {
    getSupabaseConfig();
  } catch (error) {
    return res.status(503).json({ error: "server_configuration_missing", message: error.message });
  }

  const source = await sourceRecord();
  if (!source) {
    return res.status(404).json({ error: "source_not_registered", source: SAM_SOURCE.key });
  }

  if (!["testing", "live"].includes(source.production_status)) {
    return res.status(409).json({
      error: "source_not_enabled",
      source: SAM_SOURCE.key,
      productionStatus: source.production_status,
      message: "Enable the source only after the SAM API key and terms/access review are complete."
    });
  }

  try {
    const days = numberParam(req.query?.days ?? req.body?.days, 14, 1, 365);
    const maxRecords = numberParam(req.query?.limit ?? req.body?.limit, 1000, 1, 5000);
    const pageSize = numberParam(req.query?.pageSize ?? req.body?.pageSize, 1000, 25, 1000);

    const report = await ingestSamConstructionOpportunities({
      sourceId: source.id,
      days,
      maxRecords,
      pageSize
    });

    return res.status(200).json({
      status: "success",
      source: SAM_SOURCE.name,
      sourceKey: SAM_SOURCE.key,
      ...report
    });
  } catch (error) {
    console.error("SAM construction sync failed", error);
    return res.status(500).json({
      error: "sam_sync_failed",
      message: error?.message || String(error)
    });
  }
}
