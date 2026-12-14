import { supabaseJson, chunk } from "./supabase-rest.js";

const NON_PERMIT_TYPES = new Set([
  "planning_application",
  "procurement",
  "bid_opportunity",
  "development_announcement",
  "project_website",
  "award_notice",
  "other"
]);

const PROJECT_LANGUAGE = /\b(project|development|redevelopment|construction|renovation|expansion|addition|campus|facility|center|centre|tower|apartments?|multifamily|hotel|hospital|school|warehouse|industrial|retail|office|data center|manufacturing)\b/i;

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function scoreCandidate(candidate) {
  const reasons = [];
  let score = 0;

  if (NON_PERMIT_TYPES.has(candidate.candidate_type)) {
    score += 35;
    reasons.push("project-discovery source type");
  } else if (candidate.candidate_type === "permit") {
    reasons.push("permit is supporting evidence only");
  }

  if (clean(candidate.document_url)) {
    score += 25;
    reasons.push("project document available");
  }

  const text = [candidate.title, candidate.description].map(clean).join(" ");
  if (PROJECT_LANGUAGE.test(text)) {
    score += 20;
    reasons.push("project-specific language");
  }

  if (clean(candidate.source_url)) {
    score += 10;
    reasons.push("source URL available");
  }

  if (clean(candidate.market) || clean(candidate.region) || clean(candidate.street_address)) {
    score += 5;
    reasons.push("location identified");
  }

  if (candidate.raw_payload?.estimated_value || candidate.raw_payload?.units) {
    score += 5;
    reasons.push("project scale signal available");
  }

  return {
    score: Math.min(score, 100),
    status: score >= 60 && candidate.candidate_type !== "permit" ? "qualified" : "new",
    reasons
  };
}

function normalize(candidate) {
  const normalized = {
    source_id: candidate.source_id || null,
    external_id: clean(candidate.external_id) || null,
    candidate_type: clean(candidate.candidate_type) || "other",
    title: clean(candidate.title),
    description: clean(candidate.description) || null,
    country_code: clean(candidate.country_code).toUpperCase() || null,
    region: clean(candidate.region) || null,
    market: clean(candidate.market) || null,
    street_address: clean(candidate.street_address) || null,
    postal_code: clean(candidate.postal_code) || null,
    source_url: clean(candidate.source_url) || null,
    document_url: clean(candidate.document_url) || null,
    discovered_at: candidate.discovered_at || new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
    raw_payload: candidate.raw_payload && typeof candidate.raw_payload === "object" ? candidate.raw_payload : {}
  };

  if (!normalized.title) throw new Error("candidate title is required");
  const qualification = scoreCandidate(normalized);

  return {
    ...normalized,
    qualification_status: qualification.status,
    qualification_score: qualification.score,
    qualification_reasons: qualification.reasons
  };
}

export function qualifyProjectCandidate(candidate) {
  return normalize(candidate);
}

export async function upsertProjectCandidates(candidates = []) {
  const rows = candidates.map(normalize);
  for (const batch of chunk(rows, 200)) {
    if (!batch.length) continue;
    await supabaseJson(
      "project_candidates?on_conflict=source_id,external_id",
      {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: batch
      }
    );
  }

  return {
    received: candidates.length,
    normalized: rows.length,
    qualified: rows.filter((row) => row.qualification_status === "qualified").length,
    permitOnly: rows.filter((row) => row.candidate_type === "permit").length
  };
}
