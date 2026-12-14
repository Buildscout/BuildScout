# Qualified Discovery → BuildScout Projects

BuildScout now has a controlled bridge from the discovery layer into the customer-facing \`projects\` table.

## Endpoint

POST \`/api/promote-qualified-projects\`

Requires an authenticated BuildScout session token.

Optional JSON:

\`\`\`json
{"limit":50}
\`\`\`

The endpoint selects the highest-scoring candidates where:

- \`qualification_status = qualified\`
- \`qualification_score >= 60\`
- \`candidate_type != permit\`
- \`project_id IS NULL\`

It then uses the existing promotion service to create or link the BuildScout project and preserve the discovery record as project-source evidence.

## Trust behavior

A permit can never be promoted through this endpoint.

A promoted project is marked:

- \`project_origin = discovered_project\` or \`public_procurement\`
- \`discovery_qualified = true\`
- \`discovery_confidence = high / medium / low\`

The customer-facing project model therefore knows that the project originated from a qualified discovery signal rather than a legacy permit record.

## Why this exists

Source adapters should discover and qualify opportunities. The promotion layer turns those opportunities into stable BuildScout project records that can use the existing map, project detail, Plans & Specs, Project Intelligence, CRM and pipeline features.
