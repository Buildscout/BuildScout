import { getSupabaseConfig } from "./_lib/supabase-rest.js";
import { upsertProjectCandidates } from "./_lib/project-discovery.js";

function clean(value) {
  return String(value == null ? "" : value).trim();
}

async function authenticate(req) {
  const header = String(req.headers?.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;

  const { url, serviceRoleKey } = getSupabaseConfig();
  try {
    const response = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${token}` }
    });
    return response.ok ? response.json() : null;
  } catch {
    return null;
  }
}

async function resolveSource(sourceKey) {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const endpoint = new URL(`${url}/rest/v1/source_registry`);
  endpoint.searchParams.set("select", "id,source_key,source_name,coverage_mode,production_status,source_category,country_code");
  endpoint.searchParams.set("source_key", `eq.${sourceKey}`);
  endpoint.searchParams.set("limit", "1");

  const response = await fetch(endpoint, {
    headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` }
  });
  if (!response.ok) throw new Error(await response.text());
  const rows = await response.json();
  return rows?.[0] || null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");

  if (req.method === "GET") {
    return res.status(200).json({
      status: "ok",
      service: "project-discovery",
      rule: "permits are supporting evidence; qualified discovery candidates become projects"
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  try {
    const user = await authenticate(req);
    if (!user?.id) return res.status(401).json({ error: "unauthorized" });

    const sourceKey = clean(req.body?.source_key);
    const candidates = Array.isArray(req.body?.candidates) ? req.body.candidates : [];

    if (!sourceKey) return res.status(400).json({ error: "source_key_required" });
    if (!candidates.length) return res.status(400).json({ error: "candidates_required" });
    if (candidates.length > 1000) return res.status(400).json({ error: "candidate_limit_exceeded" });

    const source = await resolveSource(sourceKey);
    if (!source) return res.status(404).json({ error: "source_not_registered" });

    if (!["project_discovery", "project_and_evidence"].includes(source.coverage_mode)) {
      return res.status(409).json({
        error: "source_not_project_discovery",
        message: "This source is evidence-only and cannot create project candidates."
      });
    }

    if (source.production_status !== "live" && source.production_status !== "testing") {
      return res.status(409).json({
        error: "source_not_enabled",
        message: "The source is registered but its adapter has not been enabled yet."
      });
    }

    const prepared = candidates.map((candidate) => ({
      ...candidate,
      source_id: source.id,
      country_code: candidate.country_code || source.country_code
    }));

    const result = await upsertProjectCandidates(prepared);

    return res.status(200).json({
      status: "accepted",
      source: source.source_key,
      sourceName: source.source_name,
      ...result
    });
  } catch (error) {
    console.error("Project discovery ingestion failed", error);
    return res.status(500).json({
      error: "project_discovery_failed",
      message: error?.message || String(error)
    });
  }
}
