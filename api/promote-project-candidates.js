import { getSupabaseConfig } from "./_lib/supabase-rest.js";
import { promoteQualifiedCandidates } from "./_lib/project-promotion.js";

async function authenticate(req) {
  const header = String(req.headers?.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;

  const { url, serviceRoleKey } = getSupabaseConfig();
  try {
    const response = await fetch(\`\${url}/auth/v1/user\`, {
      headers: { apikey: serviceRoleKey, Authorization: \`Bearer \${token}\` }
    });
    return response.ok ? response.json() : null;
  } catch {
    return null;
  }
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

    const candidateIds = Array.isArray(req.body?.candidate_ids)
      ? req.body.candidate_ids.map(String).slice(0, 100)
      : [];

    if (!candidateIds.length) {
      return res.status(400).json({ error: "candidate_ids_required" });
    }

    const result = await promoteQualifiedCandidates(candidateIds);

    return res.status(200).json({
      status: "success",
      ...result
    });
  } catch (error) {
    console.error("Qualified project promotion failed", error);
    return res.status(500).json({
      error: "project_promotion_failed",
      message: error?.message || String(error)
    });
  }
}
