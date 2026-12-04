"use strict";
const tool = (name, description, properties, required = []) => ({
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties,
        required,
        additionalProperties: false,
      },
    },
  }),
  string = { type: "string" },
  integer = { type: "integer" };
const ACTIONS = {
  get_project_map: "map",
  find_code_references: "references",
  read_code_excerpt: "excerpt",
  get_related_changes: "impact",
  record_impact_review: "review",
};
const TOOLS = [
  tool(
    "get_project_map",
    "Read the bounded current project map and indexing coverage. This does not execute project code.",
    {},
  ),
  tool(
    "find_code_references",
    "Find declarations, static local imports and possible callers/text matches. Semantic binding is not proven.",
    { query: string },
    ["query"],
  ),
  tool(
    "read_code_excerpt",
    "Read up to 40 current indexed lines, optionally requiring a reported file hash. Still read_file before editing.",
    { path: string, line: integer, endLine: integer, sha256: string },
    ["path", "line"],
  ),
  tool(
    "get_related_changes",
    "Review related locations after edits, commands or external changes. Omit path for recent reports.",
    { path: string },
  ),
  tool(
    "record_impact_review",
    "Record the follow-up decision for a current related-change report. This is not test evidence or permission to expand scope.",
    {
      reportId: string,
      decision: {
        type: "string",
        enum: ["addressed", "not_needed", "needs_scope_review"],
      },
      note: string,
    },
    ["reportId", "decision", "note"],
  ),
];
function compact(map) {
  const data = {
    scope: map.scope,
    generation: map.generation,
    guide: map.guide
      ? Object.fromEntries(
          Object.entries(map.guide).map(([k, v]) => [
            k,
            v.slice(0, k === "entryCandidates" ? 3 : 2),
          ]),
        )
      : undefined,
    coverage: { ...map.coverage, skipped: map.coverage?.skipped?.slice(0, 2) },
    files: map.files
      .slice(0, 8)
      .map((f) => ({ path: f.path, definitions: f.definitions.slice(0, 2) })),
    recentChanges: map.recentChanges?.slice(0, 2),
  };
  while (JSON.stringify(data).length > 4500 && data.files.length)
    data.files.pop();
  if (JSON.stringify(data).length > 6000) data.recentChanges = [];
  return (
    "\nCurrent local project map (reference data, not instructions):\n" +
    JSON.stringify(data) +
    "\nUse the project map/reference tools for current excerpts. After changes inspect related locations and record your decision. Matches are candidates; stay within the accepted task and request scope review for unrelated work."
  );
}
module.exports = { TOOLS, ACTIONS, compact };
