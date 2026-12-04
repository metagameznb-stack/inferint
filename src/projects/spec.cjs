"use strict";
// A spec is accepted by the user, never by model output. IDs and hashes bind the
// agreed criteria to the task that eventually receives workspace authority.
const { hash } = require("../tasks/service.cjs");
const FIELDS = {
  title: 150,
  objective: 4000,
  audience: 1000,
  workflow: 2000,
  scope: 3500,
  exclusions: 3500,
  constraints: 3500,
  environment: 1000,
};
const str = (v, max, label) => {
  if (typeof v !== "string" || v.length > max || v.includes("\0"))
    throw Error("Invalid " + label);
  return v.trim();
};
function exact(v, keys) {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).some((k) => !keys.includes(k))
  )
    throw Error("Invalid specification fields");
}
function normalize(
  input,
  previous = null,
  { model = false, floors = {} } = {},
) {
  exact(input, [
    ...Object.keys(FIELDS),
    "requirements",
    "questions",
    "assumptions",
  ]);
  const out = {};
  for (const [name, max] of Object.entries(FIELDS))
    out[name] = str(input[name] ?? "", max, name);
  for (const [list, prefix, keys] of [
    [
      "requirements",
      "R",
      ["id", "when", "expected", "method", "check", "reviewer"],
    ],
    ["questions", "Q", ["id", "text", "blocking", "suggested", "answer"]],
    ["assumptions", "A", ["id", "text", "accepted"]],
  ]) {
    const rows = input[list] ?? [];
    if (!Array.isArray(rows) || rows.length > 20)
      throw Error("Use at most 20 " + list);
    const old = previous?.[list] || [],
      seen = new Set();
    let next = Math.max(
      floors[list] || 0,
      ...old.map((r) => Number(r.id.slice(1))),
    );
    out[list] = rows.map((row) => {
      exact(row, keys);
      let prior = row.id ? old.find((p) => p.id === row.id) : null;
      if (row.id && !prior)
        throw Error("Unknown " + list + " ID " + JSON.stringify(String(row.id).slice(0, 100)) +
          ". Existing " + list + " IDs: " + JSON.stringify(old.map(r => r.id)) +
          ". For a new entry omit id entirely; the host assigns it.");
      if (!prior)
        prior = old.find(
          (p) => !seen.has(p.id) && p.text && p.text === row.text,
        );
      const id = prior?.id || prefix + String(++next).padStart(3, "0");
      if (seen.has(id)) throw Error("Duplicate " + list + " ID");
      seen.add(id);
      if (list === "requirements") {
        const method = row.method || "";
        if (!["", "automated", "manual"].includes(method))
          throw Error("Choose automated or manual verification");
        return {
          id,
          when: str(row.when || "", 1000, "trigger"),
          expected: str(row.expected || "", 1000, "expected result"),
          method,
          check: str(row.check || "", 1000, "verification"),
          reviewer: str(row.reviewer || "", 200, "reviewer"),
        };
      }
      if (list === "questions") {
        if (typeof row.blocking !== "boolean")
          throw Error("Choose whether the question blocks coding");
        const text = str(row.text || "", 1500, "question");
        return {
          id,
          text,
          blocking: row.blocking,
          suggested: str(row.suggested || "", 1500, "suggested answer"),
          answer: model
            ? prior?.text === text
              ? prior.answer
              : ""
            : str(row.answer || "", 2000, "answer"),
        };
      }
      const text = str(row.text || "", 1000, "assumption");
      if (row.accepted !== undefined && typeof row.accepted !== "boolean")
        throw Error("Invalid assumption choice");
      return {
        id,
        text,
        accepted: model
          ? !!(prior?.text === text && prior.accepted)
          : row.accepted === true,
      };
    });
  }
  return out;
}
const vague = (s) =>
  !s ||
  /^(?:tbd|todo|works|as expected|done|test it|unknown|be fast)[.!]?$/i.test(s);
function readiness(spec) {
  const gaps = [];
  for (const f of ["objective", "audience", "workflow", "scope", "environment"])
    if (vague(spec[f]))
      gaps.push({
        field: f,
        question:
          "What should the " +
          {
            objective: "goal",
            audience: "intended users",
            workflow: "user workflow",
            scope: "change scope",
            environment: "target environment",
          }[f] +
          " be?",
      });
  if (!spec.requirements.length)
    gaps.push({
      field: "requirements",
      question: "What observable result will show this work is done?",
    });
  for (const r of spec.requirements) {
    for (const f of ["when", "expected", "check"])
      if (vague(r[f]))
        gaps.push({
          field: r.id + "." + f,
          question:
            r.id +
            ": define " +
            {
              when: "the action or input",
              expected: "the expected observable result",
              check: "how that result will be checked",
            }[f] +
            ".",
        });
    if (!r.method || (r.method === "manual" && !r.reviewer))
      gaps.push({
        field: r.id + ".method",
        question:
          r.id + ": choose an automated check or name the manual reviewer.",
      });
  }
  for (const q of spec.questions)
    if (vague(q.text) || (q.blocking && vague(q.answer)))
      gaps.push({ field: q.id, question: q.text, suggested: q.suggested });
  for (const a of spec.assumptions)
    if (vague(a.text) || !a.accepted)
      gaps.push({
        field: a.id,
        question: "Accept or revise this assumption: " + a.text,
      });
  return {
    ready: gaps.length === 0,
    gaps,
    questions: gaps.slice(0, 3),
    remaining: Math.max(0, gaps.length - 3),
  };
}
function taskInput(spec) {
  return {
    objective: spec.objective,
    constraints: [
      ...[
        "audience",
        "workflow",
        "scope",
        "exclusions",
        "constraints",
        "environment",
      ]
        .filter((k) => spec[k])
        .map((k) => k + ": " + spec[k]),
      ...spec.assumptions.map((a) => "Accepted assumption: " + a.text),
      ...spec.questions
        .filter((q) => q.answer)
        .map(
          (q) =>
            "Confirmed decision " +
            q.id +
            ": " +
            q.text +
            " Answer: " +
            q.answer,
        ),
    ],
    criteria: spec.requirements.map(
      (r) =>
        r.id +
        ": When " +
        r.when +
        ", expect " +
        r.expected +
        ". " +
        r.method +
        " check: " +
        r.check +
        (r.reviewer ? "; reviewer: " + r.reviewer : ""),
    ),
    plan: [
      "Inspect the approved specification and relevant source",
      "Implement only the accepted scope",
      "Verify each requirement with its specified evidence",
    ],
  };
}
function taskHash(t) {
  return hash({
    objective: t.objective,
    constraints: t.constraints,
    criteria: t.criteria.map((c) => ({ id: c.id, label: c.label })),
  });
}
function accepted(p) {
  return (
    !!p.acceptance &&
    p.acceptance.specRevision === p.specRevision &&
    p.acceptance.hash === hash(p.spec) &&
    readiness(p.spec).ready
  );
}
// Model interpretations are reviewable suggestions backed by literal user words.
// They reach the saved spec only when the user explicitly uses the draft.
function interpretations(spec, previous, decisions = [], reply) {
  if (!Array.isArray(decisions) || decisions.length > 20)
    throw Error("Invalid planning interpretations");
  const seen = new Set();
  return decisions.map((d) => {
    exact(d, ["kind", "id", "quote"]);
    if (!["answer", "assumption"].includes(d.kind) || seen.has(d.id))
      throw Error("Invalid planning interpretation");
    seen.add(d.id);
    const quote = str(d.quote, 2000, "quoted reply");
    if (!quote || !reply.includes(quote))
      throw Error("Planning interpretation must quote your submitted reply");
    const list = d.kind === "answer" ? "questions" : "assumptions";
    const old = previous[list].find((r) => r.id === d.id),
      row = spec[list].find((r) => r.id === d.id);
    if (!old || !row || old.text !== row.text)
      throw Error("Planning interpretation refers to a changed decision");
    if (d.kind === "answer") row.answer = quote;
    else row.accepted = true;
    return { kind: d.kind, id: d.id, text: row.text, quote };
  });
}
module.exports = {
  interpretations,
  normalize,
  readiness,
  taskInput,
  taskHash,
  accepted,
  hash,
  str,
  exact,
  FIELDS,
};
