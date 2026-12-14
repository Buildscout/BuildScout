import { getSupabaseConfig } from "./_lib/supabase-rest.js";
import { DALLAS_PLANNING_SOURCE, ingestDallasPlanningCandidates } from "./_lib/dallas-planning-source.js";

function bearer(req) {
  const header = String(req.headers?.authorization || "");
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

function authorized(req) {
  const token = bearer(req);
  const allowed = [process.env.CRON_SECRET, process.env.BUILDSCOUT_SYNC_SECRET].filter(Boolean);
  return allowed.length > 0 && allowed.includes(token);
}

async function sourceRecord() {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const endpoint = new URL(url + "/rest/v1/source_registry");
  endpoint.searchParams.set("select", "id,source_key,source_name,production_status,coverage_mode,country_code");
  endpoint.searchParams.set("source_key", "eq." + DALLAS_PLANNING_SOURCE.key);
  endpoint.searchParams.set("limit", "1");

  const response = await fetch(endpoint, {
    headers: { apikey: serviceRoleKey, Authorization: "Bearer " + serviceRoleKey }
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
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });

  try {
    getSupabaseConfig();
  } catch (error) {
    return res.status(503).json({ error: "server_configuration_missing", message: error.message });
  }

  const source = await sourceRecord();
  if (!source) return res.status(404).json({ error: "source_not_registered", source: DALLAS_PLANNING_SOURCE.key });

  if (!["testing", "live"].includes(source.production_status) || (source.production_status === "live" && source.terms_reviewed !== true)) {
    return res.status(409).json({
      error: "source_not_enabled",
      source: DALLAS_PLANNING_SOURCE.key,
      productionStatus: source.production_status,
      message: "Enable Dallas planning discovery only after the official GIS source and terms are reviewed."
    });
  }

  try {
    const maxRecords = Math.max(1, Math.min(Math.floor(Number(req.query?.limit ?? req.body?.limit) || 5000), 20000));
    const pageSize = Math.max(25, Math.min(Math.floor(Number(req.query?.pageSize ?? req.body?.pageSize) || 500), 2000));
    const researchLimit = Math.max(0, Math.min(Math.floor(Number(req.query?.researchLimit ?? req.body?.researchLimit) || 100), 500));

    const report = await ingestDallasPlanningCandidates({
      sourceId: source.id,
      maxRecords,
      pageSize,
      researchLimit
    });

    return res.status(200).json({
      status: "success",
      source: DALLAS_PLANNING_SOURCE.name,
      sourceKey: DALLAS_PLANNING_SOURCE.key,
      ...report
    });
  } catch (error) {
    console.error("Dallas planning discovery sync failed", error);
    return res.status(500).json({
      error: "dallas_planning_sync_failed",
      message: error?.message || String(error)
    });
  }
}
