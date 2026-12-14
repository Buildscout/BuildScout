import { getSupabaseConfig } from "./_lib/supabase-rest.js";
import { promoteQualifiedCandidates } from "./_lib/project-promotion.js";

async function authenticate(req) {
  const header = String(req.headers?.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  const { url, serviceRoleKey } = getSupabaseConfig();
  const response = await fetch(url + "/auth/v1/user", {
    headers: { apikey: serviceRoleKey, Authorization: "Bearer " + token }
  });
  return response.ok ? response.json() : null;
}

async function getCandidateIds(limit) {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const endpoint = new URL(url + "/rest/v1/project_candidates");
  endpoint.searchParams.set("select", "id");
  endpoint.searchParams.set("qualification_status", "eq.qualified");
  endpoint.searchParams.set("project_id", "is.null");
  endpoint.searchParams.set("candidate_type", "not.eq.permit");
  endpoint.searchParams.set("qualification_score", "gte.60");
  endpoint.searchParams.set("order", "qualification_score.desc,last_seen_at.desc");
  endpoint.searchParams.set("limit", String(limit));

  const response = await fetch(endpoint, {
    headers: { apikey: serviceRoleKey, Authorization: "Bearer " + serviceRoleKey }
  });
  if (!response.ok) throw new Error(await response.text());
  const rows = await response.json();
  return Array.isArray(rows) ? rows.map(row => String(row.id)) : [];
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  try {
    const user = await authenticate(req);
    if (!user?.id) return res.status(401).json({ error: "unauthorized" });

    const limit = Math.max(1, Math.min(Number(req.body?.limit) || 50, 100));
    const candidateIds = await getCandidateIds(limit);

    if (!candidateIds.length) {
      return res.status(200).json({
        status: "success",
        message: "No unpromoted qualified discovery candidates are waiting.",
        requested: 0,
        promoted: 0,
        projectIds: []
      });
    }

    const result = await promoteQualifiedCandidates(candidateIds);

    return res.status(200).json({
      status: "success",
      ...result
    });
  } catch (error) {
    console.error("Qualified discovery promotion failed", error);
    return res.status(500).json({
      error: "qualified_discovery_promotion_failed",
      message: error?.message || String(error)
    });
  }
}
