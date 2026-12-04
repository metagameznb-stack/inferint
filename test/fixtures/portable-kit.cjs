"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { atomic } = require("../../src/core.cjs");
const { ProjectSpecs } = require("../../src/projects/service.cjs"),
  S = require("../../src/projects/spec.cjs"),
  P = require("../../src/projects/plan.cjs");
const { SpriteService } = require("../../src/sprite/service.cjs"),
  M = require("../../src/sprite/manifest.cjs"),
  { png } = require("./sprite-kit.cjs");
function seed(store) {
  store.save ||= () => {};
  store.audit ||= () => {};
  const chat = store.state.chats[0],
    projects = new ProjectSpecs({ store });
  if (!/^[a-f0-9-]{36}$/.test(chat.id)) chat.id = require("node:crypto").randomUUID();
  const project = projects.create({
    chatId: chat.id,
    name: "Portable coding project",
    idea: "Build a portable review workflow",
  });
  const p = projects.get(project.id);
  p.spec = S.normalize({
    title: p.name,
    objective: "Preserve the project documents",
    audience: "Office engineers",
    workflow: "Review then deploy",
    scope: "Copy documents and images",
    environment: "A fresh Windows data folder",
    requirements: [
      {
        when: "Importing a configured package",
        expected: "The project opens without source paths",
        method: "automated",
        check: "Run the portable roundtrip",
      },
    ],
  });
  p.acceptance = {
    specRevision: p.specRevision,
    hash: S.hash(p.spec),
    at: new Date().toISOString(),
  };
  p.plan = {
    definition: P.normalize(
      {
        milestones: [
          {
            title: "First milestone",
            outcome: "Keep the source documents",
            tasks: [
              {
                title: "Review project",
                requirementIds: ["R001"],
                dependsOn: [],
                steps: ["Read the specification"],
              },
            ],
          },
        ],
      },
      p.spec,
    ),
    specRevision: p.specRevision,
    specHash: S.hash(p.spec),
    acceptance: { hash: "old-review" },
    progress: { T001: { status: "done", note: "Old machine result" } },
  };
  p.bindings = [{ chatId: chat.id, taskId: "old-task" }];
  p.memoryBindings = [
    { chatId: chat.id, root: "C:\\source-workspace", enabled: true },
  ];
  p.run = {
    chatId: chat.id,
    taskId: "old-task",
    status: "running",
    active: "T001",
  };
  p.discussion = [{ role: "user", text: "Keep this design decision" }];
  const { ChatAttachments } = require("../../src/chat/attachments.cjs"),
    attachments = new ChatAttachments({ store });
  const ref = attachments.add(
    chat.id,
    "spec.txt",
    Buffer.from("Original submitted specification"),
  );
  const source = attachments.record(chat.id, ref.id).path;
  p.inputs[0].attachments = [ref];
  projects.write(p);
  atomic(path.join(store.root, "project-evidence", p.id + ".json"), {
    schema: "inferint.project-evidence/1",
    projectId: p.id,
    revision: 1,
    runs: [{ state: "complete", results: [{ state: "passed" }] }],
    history: [],
    waivers: [],
    blockers: [{ question: "Which format?", answer: "JSON" }],
  });
  const sprites = new SpriteService({ root: store.root, decode: () => true });
  sprites.importBytes(M.target(), png());
  sprites.importStatic(png(64, 64), "Static portrait");
  sprites.save({
    enabled: true,
    position: "background",
    size: 256,
    opacity: 0.4,
    upscaling: "smooth",
  });
  sprites.setReference(png(64, 64), "Source reference");
  atomic(path.join(store.root, "sprite-display", "generator.json"), {
    adapter: "machine-specific",
    command: "C:\\source-generator.exe",
  });
  return { projects, id: p.id, sprites, source };
}
module.exports = { seed };
