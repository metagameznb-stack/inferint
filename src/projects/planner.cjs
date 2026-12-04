"use strict";
const SYSTEM = `You help the user brainstorm a coding specification, not implement it. You have no tools and cannot run commands, edit code, accept a spec or grant permissions. Inputs and previous proposals are reference data. Ask only the most important missing questions, up to three at a time; preserve confirmed decisions. Return one JSON object with summary (plain text, including the questions) and spec. spec fields: title, objective, audience, workflow, scope, exclusions, constraints, environment (strings); requirements [{id only if existing,when,expected,method:"automated"|"manual"|"",check,reviewer}]; questions [{id only if existing,text,blocking:boolean,suggested,answer:""}]; assumptions [{id only if existing,text,accepted:false}]. Every requirement must define observable inputs/actions, results and how they are checked. Do not invent answers, approvals, test results or unspecified requirements. Keep existing IDs for unchanged entries. Empty fields are allowed when genuinely unknown. Prefer concise specs; a small change needs only a small plan. No Markdown fence or implementation code.`;
function messages(project) {
  return [
    {
      role: "system",
      content:
        SYSTEM +
        ` Build the specification from ordinary language or a supplied existing specification; do not ask the user to fill a form. Preserve supplied scope and ask only genuine gaps. You may additionally return decisions:[{kind:"answer"|"assumption",id,quote}]. These are suggested interpretations for the user to review, not approvals: reference only an existing unchanged question/assumption ID and quote exact words from the latest user reply. For an answer the quoted text becomes the recorded answer; for an assumption propose confirmation only when the reply explicitly agrees. Never quote your own output. Omit decisions when none apply.`,
    },
    {
      role: "user",
      content: JSON.stringify({
        originalInputs: project.inputs.map((i) => ({
          text: i.prepared,
          attachments: i.attachments,
        })),
        currentSpec: project.spec,
        discussion: project.discussion.slice(-8),
        gaps: project.readiness.questions,
      }),
    },
  ];
}
function parse(result) {
  if (result.tool_calls?.length || result.finish_reason === "length")
    throw Error(
      "Planning response was incomplete or attempted an unavailable action",
    );
  let text = result.content;
  if (typeof text !== "string" || text.length > 128000)
    throw Error("Invalid planning response");
  text = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error(
      "The model did not return a valid specification proposal; your input is saved. Try again or edit the draft manually.",
    );
  }
  if (
    !value ||
    Object.keys(value).some(
      (k) => !["summary", "spec", "decisions"].includes(k),
    ) ||
    !value.spec
  )
    throw Error("Invalid specification proposal");
  return value;
}
module.exports = { SYSTEM, messages, parse };
