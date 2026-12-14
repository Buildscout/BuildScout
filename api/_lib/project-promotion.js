import { supabaseJson, chunk } from "./supabase-rest.js";

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function confidence(score) {
  if (Number(score) >= 85) return "high";
  if (Number(score) >= 70) return "medium";
  return "low";
}

function projectType(candidate) {
  const text = [candidate.title, candidate.description].map(clean).join(" ").toLowerCase();
  if (/hospital|medical|clinic/.test(text)) return "Healthcare";
  if (/school|university|college/.test(text)) return "Education";
  if (/warehouse|distribution|industrial|manufacturing/.test(text)) return "Industrial";
  if (/hotel|hospitality/.test(text)) return "Hospitality";
  if (/retail|store|shopping/.test(text)) return "Retail";
  if (/office|headquarters/.test(text)) return "Office";
  if (/road|highway|bridge|utility|water|sewer/.test(text)) return "Civil / Infrastructure";
  return "Commercial Construction";
}

function valueFromPayload(candidate) {
  const payload = candidate.raw_payload && typeof candidate.raw_payload === "object" ? candidate.raw_payload : {};
  const value = payload.estimated_value ?? payload.estimatedValue ?? payload.awardAmount ?? payload.amount;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

async function getCandidates(ids) {
  const encoded = ids.map(id => String(id).trim()).filter(Boolean);
  if (!encoded.length) return [];
  const query = new URLSearchParams({
    select: "id,source_id,external_id,candidate_type,title,description,country_code,region,market,street_address,postal_code,source_url,document_url,raw_payload,qualification_status,qualification_score,project_id",
    id: \`in.(\${encoded.join(",")})\`,
    order: "created_at.asc"
  });
  return await supabaseJson(\`project_candidates?\${query.toString()}\`);
}

async function insertProjects(rows) {
  const saved = [];
  for (const batch of chunk(rows, 100)) {
    const rowsSaved = await supabaseJson("projects", {
      method: "POST",
      prefer: "return=representation",
      body: batch
    });
    if (Array.isArray(rowsSaved)) saved.push(...rowsSaved);
  }
  return saved;
}

async function getSourceNames(sourceIds) {
  const ids = [...new Set(sourceIds.map(value => clean(value)).filter(Boolean))];
  if (!ids.length) return new Map();
  const query = new URLSearchParams({
    select: "id,source_name,source_type",
    id: `in.(${ids.join(",")})`
  });
  const rows = await supabaseJson(`source_registry?${query.toString()}`);
  return new Map((Array.isArray(rows) ? rows : []).map(row => [String(row.id), row]));
}

async function addProjectSources(links, candidatesById, sourceNames) {
  const rows = [];
  for (const link of links) {
    const candidate = candidatesById.get(link.candidateId);
    if (!candidate?.source_url) continue;
    const source = sourceNames.get(String(candidate.source_id));
    rows.push({
      project_id: link.projectId,
      source_name: source?.source_name || "BuildScout Project Discovery",
      source_type: source?.source_type === "licensed_provider" ? "licensed_provider" : "official_public_record",
      source_record_id: candidate.external_id || candidate.id,
      source_url: candidate.source_url,
      observed_at: candidate.last_seen_at || new Date().toISOString(),
      verified_at: new Date().toISOString(),
      confidence: "source-backed",
      metadata: {
        candidate_type: candidate.candidate_type,
        qualification_score: Number(candidate.qualification_score) || 0,
        document_url: candidate.document_url || null
      }
    });
  }

  for (const batch of chunk(rows, 100)) {
    if (!batch.length) continue;
    await supabaseJson("project_sources?on_conflict=project_id,source_name,source_record_id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: batch
    });
  }
}

export async function promoteQualifiedCandidates(candidateIds = []) {
  const candidates = await getCandidates(candidateIds);
  const rejected = [];
  const eligible = [];

  for (const candidate of candidates) {
    if (candidate.candidate_type === "permit") {
      rejected.push({ id: candidate.id, reason: "permit_is_supporting_evidence_only" });
      continue;
    }
    if (candidate.qualification_status !== "qualified" || Number(candidate.qualification_score) < 60) {
      rejected.push({ id: candidate.id, reason: "candidate_not_qualified" });
      continue;
    }
    eligible.push(candidate);
  }

  const existingByUrl = new Map();
  const urls = [...new Set(eligible.map(c => clean(c.source_url)).filter(Boolean))];
  for (const url of urls) {
    const query = new URLSearchParams({
      select: "id,source_url",
      source_url: \`eq.\${url}\`,
      limit: "1"
    });
    const rows = await supabaseJson(\`projects?\${query.toString()}\`);
    if (Array.isArray(rows) && rows[0]) existingByUrl.set(url, rows[0]);
  }

  const toInsert = [];
  const linkForInsert = [];

  for (const candidate of eligible) {
    if (candidate.project_id) {
      rejected.push({ id: candidate.id, reason: "already_promoted", projectId: candidate.project_id });
      continue;
    }

    const existing = existingByUrl.get(clean(candidate.source_url));
    if (existing?.id) {
      linkForInsert.push({ candidateId: candidate.id, projectId: existing.id });
      continue;
    }

    toInsert.push({
      name: candidate.title,
      city: candidate.market || null,
      street_address: candidate.street_address || null,
      zip_code: candidate.postal_code || null,
      project_type: projectType(candidate),
      stage: "Opportunity",
      estimated_value: valueFromPayload(candidate),
      opportunity_score: Number(candidate.qualification_score) || 0,
      units: null,
      expected_start: null,
      general_contractor: null,
      permit_number: null,
      source_name: "BuildScout Project Discovery",
      source_url: candidate.source_url || null,
      last_verified: new Date().toISOString(),
      project_origin: candidate.candidate_type === "procurement" || candidate.candidate_type === "award_notice"
        ? "public_procurement"
        : "discovered_project",
      discovery_qualified: true,
      discovery_confidence: confidence(candidate.qualification_score)
    });
    linkForInsert.push({ candidateId: candidate.id, projectId: null });
  }

  const inserted = await insertProjects(toInsert);
  let insertedIndex = 0;
  for (const link of linkForInsert) {
    if (link.projectId) continue;
    link.projectId = inserted[insertedIndex++]?.id || null;
  }

  const links = linkForInsert.filter(link => link.projectId);
  const candidatesById = new Map(candidates.map(candidate => [String(candidate.id), candidate]));
  const sourceNames = await getSourceNames(candidates.map(candidate => candidate.source_id));
  await addProjectSources(links, candidatesById, sourceNames);

  for (const link of links) {
    await supabaseJson(\`project_candidates?id=eq.\${encodeURIComponent(link.candidateId)}\`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: {
        project_id: link.projectId,
        qualification_status: "merged",
        updated_at: new Date().toISOString()
      }
    });
  }

  return {
    requested: candidateIds.length,
    found: candidates.length,
    promoted: inserted.length,
    linkedExisting: links.length - inserted.length,
    rejected,
    projectIds: inserted.map(row => row.id).concat(links.filter(link => !inserted.some(row => row.id === link.projectId)).map(link => link.projectId))
  };
}
