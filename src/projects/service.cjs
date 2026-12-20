"use strict";
// Project records are durable and separate from conversations and derived indexes.
// No project file, model answer or imported conversation grants execution rights.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { atomic } = require("../core.cjs"),
  S = require("./spec.cjs");
const uuid = (v) => typeof v === "string" && /^[a-f0-9-]{36}$/.test(v),
  MAX = 2 * 1024 ** 2;
const defaultSettings = () => ({
  workspaceRoot: null,
  language: "",
  repository: null,
  references: [],
});
// Per-project coding settings are inert reference metadata (owner feedback,
// 2026-12-20): they never grant execution rights. Workspace authority still
// comes only from approved task workspace configuration.
function mergeSettings(current, patch) {
  const base = {
    ...defaultSettings(),
    ...(current && typeof current === "object" ? current : {}),
  };
  if (!Array.isArray(base.references)) base.references = [];
  if (patch && typeof patch === "object") {
    if (patch.workspaceRoot !== undefined) {
      if (patch.workspaceRoot !== null) {
        if (
          typeof patch.workspaceRoot !== "string" ||
          !path.isAbsolute(patch.workspaceRoot)
        )
          throw Error("Workspace location must be an absolute folder path");
        base.workspaceRoot = patch.workspaceRoot;
      } else base.workspaceRoot = null;
    }
    if (patch.language !== undefined) {
      if (
        typeof patch.language !== "string" ||
        patch.language.length > 80 ||
        patch.language.includes("\0")
      )
        throw Error("Invalid preferred language");
      base.language = patch.language.trim();
    }
    if (patch.repository !== undefined) {
      if (
        patch.repository !== null &&
        (typeof patch.repository !== "string" ||
          patch.repository.length > 300 ||
          patch.repository.includes("\0"))
      )
        throw Error("Invalid repository connection");
      base.repository =
        typeof patch.repository === "string"
          ? patch.repository.trim() || null
          : null;
    }
  }
  return base;
}
class ProjectSpecs {
  constructor({ store, busy = () => false, changed = () => {} }) {
    Object.assign(this, { store, busy, changed });
    this.root = path.join(store.root, "projects");
    fs.mkdirSync(this.root, { recursive: true });
    this.jobs = new Map();
    this.cache = new Map();
    this.directory();
  }
  directory() {
    if (fs.lstatSync(this.root).isSymbolicLink())
      throw Error("Linked project storage is not allowed");
  }
  file(id) {
    this.directory();
    if (!uuid(id)) throw Error("Invalid project ID");
    return path.join(this.root, id + ".json");
  }
  chat(id) {
    const c = this.store.state.chats.find((c) => c.id === id);
    if (!c) throw Error("Conversation not found");
    return c;
  }
  get(id) {
    const f = this.file(id),
      s = fs.lstatSync(f);
    if (!s.isFile() || s.isSymbolicLink() || s.size > MAX)
      throw Error("Invalid project record");
    const key = [s.size, s.mtimeMs, s.ctimeMs].join(":");
    let p = this.cache.get(id);
    if (p?.key !== key) {
      const value = JSON.parse(fs.readFileSync(f));
      if (
        value.schema !== "inferint.project/1" ||
        value.id !== id ||
        !Number.isSafeInteger(value.revision) ||
        !Number.isSafeInteger(value.specRevision) ||
        !Array.isArray(value.inputs) ||
        !Array.isArray(value.history) ||
        !Array.isArray(value.bindings)
      )
        throw Error("Project record needs recovery");
      if (S.hash(S.normalize(value.spec, value.spec)) !== S.hash(value.spec))
        throw Error("Project specification is invalid");
      if (
        !value.settings ||
        typeof value.settings !== "object" ||
        Array.isArray(value.settings)
      )
        value.settings = defaultSettings();
      p = { key, value };
      this.cache.set(id, p);
    }
    return structuredClone(p.value);
  }
  summary() {
    this.directory();
    return fs
      .readdirSync(this.root)
      .filter((f) => /^[a-f0-9-]{36}\.json$/.test(f))
      .slice(0, 64)
      .map((f) => {
        const id = f.slice(0, -5);
        try {
          const p = this.get(id);
          return {
            id,
            name: p.name,
            revision: p.revision,
            specRevision: p.specRevision,
            status: S.accepted(p) ? "accepted" : "draft",
            busy: this.jobs.has(id),
          };
        } catch {
          return { id, name: "Project needs recovery", status: "unavailable" };
        }
      });
  }
  view(id) {
    const p = this.get(id);
    return {
      ...p,
      specHash: S.hash(p.spec),
      status: S.accepted(p) ? "accepted" : "draft",
      readiness: S.readiness(p.spec),
      busy: this.jobs.has(id),
    };
  }
  ensureIdle(p) {
    if (
      this.jobs.has(p.id) ||
      p.bindings.some((b) => this.busy(b.chatId)) ||
      this.store.state.chats.some(
        (c) => c.projectId === p.id && this.busy(c.id),
      )
    )
      throw Error(
        "Stop the active project work before changing its specification",
      );
  }
  write(p) {
    p.updated = new Date().toISOString();
    const bytes = Buffer.byteLength(JSON.stringify(p));
    if (bytes > MAX)
      throw Error(
        "Project record reached its 2 MiB budget; retain this project and start a new one for further planning",
      );
    atomic(this.file(p.id), p);
    this.cache.delete(p.id);
    this.changed();
    return this.view(p.id);
  }
  edit(id, revision, fn) {
    const p = this.get(id);
    this.ensureIdle(p);
    if (p.revision !== revision)
      throw Error("Project changed; refresh before saving");
    fn(p);
    p.revision++;
    return this.write(p);
  }
  setSettings({ projectId, expectedRevision, settings }) {
    return this.edit(projectId, expectedRevision, (p) => {
      p.settings = mergeSettings(p.settings, settings);
    });
  }
  attachReference({ projectId, expectedRevision, sourcePath }) {
    return this.edit(projectId, expectedRevision, (p) => {
      if (typeof sourcePath !== "string" || !path.isAbsolute(sourcePath))
        throw Error("Choose a reference file");
      const stat = fs.lstatSync(sourcePath);
      if (stat.isSymbolicLink() || !stat.isFile())
        throw Error("References must be real files");
      if (stat.size > 10 * 1024 ** 2)
        throw Error("Reference files are limited to 10 MiB");
      const name = path.basename(sourcePath).slice(0, 200) || "reference";
      const sha256 = crypto
        .createHash("sha256")
        .update(fs.readFileSync(sourcePath))
        .digest("hex");
      if (
        p.settings.references.some((r) => r.name === name && r.sha256 === sha256)
      )
        return;
      const dir = path.join(this.root, "references", projectId);
      fs.mkdirSync(dir, { recursive: true });
      const storedName =
        new Date().toISOString().replace(/[:.]/g, "-") + "-" + name;
      fs.copyFileSync(sourcePath, path.join(dir, storedName));
      p.settings.references.push({
        name,
        storedName,
        sha256,
        size: stat.size,
        addedAt: new Date().toISOString(),
      });
    });
  }
  create({ chatId, name, idea, prepared = null, requestId = null }) {
    const chat = this.chat(chatId);
    if (chat.projectId || chat.taskRecord)
      throw Error("Use a new conversation to create a project plan");
    if (this.busy(chatId)) throw Error("Conversation is running");
    if (this.summary().length >= 64) throw Error("Project library is full");
    S.str(idea, 500000, "planning input");
    const id = crypto.randomUUID(),
      spec = S.normalize({
        title: name,
        objective: idea.length <= 4000 ? idea : "",
      });
    const input = {
      id: crypto.randomUUID(),
      chatId,
      requestId,
      text: idea,
      prepared: prepared?.text || idea,
      attachments: prepared?.input?.attachments || [],
      at: new Date().toISOString(),
    };
    if (input.prepared.length > 160000)
      throw Error("Planning sources exceed the 160,000-character budget");
    const p = {
      schema: "inferint.project/1",
      evidenceRequired: true,
      id,
      name: S.str(name, 150, "project name"),
      revision: 1,
      specRevision: 1,
      spec,
      history: [],
      inputs: [input],
      discussion: [],
      proposal: null,
      bindings: [],
      acceptance: null,
      created: new Date().toISOString(),
    };
    if (!p.name || !idea.trim())
      throw Error("Name the project and provide an idea or specification");
    this.write(p);
    chat.projectId = id;
    try {
      this.store.save();
    } catch (e) {
      delete chat.projectId;
      fs.unlinkSync(this.file(id));
      this.cache.delete(id);
      throw e;
    }
    this.changed();
    return this.view(id);
  }
  use({ chatId, projectId }) {
    const c = this.chat(chatId),
      p = this.get(projectId);
    this.ensureIdle(p);
    if (
      this.busy(chatId) ||
      c.taskRecord ||
      (c.projectId && c.projectId !== projectId)
    )
      throw Error(
        "Use an idle conversation without a task to attach this project",
      );
    const before = c.projectId;
    c.projectId = projectId;
    try {
      this.store.save();
    } catch (e) {
      c.projectId = before;
      throw e;
    }
    this.changed();
    return this.view(projectId);
  }
  floors(p) {
    return Object.fromEntries(
      ["requirements", "questions", "assumptions"].map((k) => [
        k,
        Math.max(
          0,
          ...[p.spec, ...p.history.map((h) => h.spec)].flatMap((s) =>
            s[k].map((r) => Number(r.id.slice(1))),
          ),
        ),
      ]),
    );
  }
  replace(p, next) {
    p.history.push({
      revision: p.specRevision,
      spec: p.spec,
      acceptance: p.acceptance,
      ...(p.plan ? { plan: p.plan, run: p.run } : {}),
      ...(p.evidence ? {evidence:p.evidence} : {}),
    });
    p.spec = next;
    p.specRevision++;
    p.acceptance = null;
    p.proposal = null;
    delete p.plan;
    delete p.run;
  }
  save({ projectId, expectedRevision, spec }) {
    return this.edit(projectId, expectedRevision, (p) =>
      this.replace(p, S.normalize(spec, p.spec, { floors: this.floors(p) })),
    );
  }
  accept({ projectId, expectedRevision, expectedHash }) {
    return this.edit(projectId, expectedRevision, (p) => {
      if (expectedHash !== S.hash(p.spec))
        throw Error("The reviewed specification changed");
      const r = S.readiness(p.spec);
      if (!r.ready)
        throw Error(
          "Define done before coding: " +
            r.questions.map((q) => q.question).join(" "),
        );
      p.acceptance = {
        specRevision: p.specRevision,
        hash: S.hash(p.spec),
        at: new Date().toISOString(),
        reviewer: "local-user",
      };
    });
  }
  async brainstorm({ projectId, expectedRevision, text }, complete) {
    let p = this.get(projectId);
    this.ensureIdle(p);
    if (p.revision !== expectedRevision)
      throw Error("Project changed; refresh");
    text = S.str(text, 8000, "brainstorming note");
    if (!text) throw Error("Enter a planning question or answer");
    const controller = new AbortController();
    p.discussion.push({ role: "user", text, at: new Date().toISOString() });
    p.revision++;
    this.write(p);
    const revision = p.revision;
    this.jobs.set(projectId, controller);
    this.changed();
    try {
      const snapshot = this.view(projectId);
      const repaired = await require("./proposal-recovery.cjs").recover({
        signal: controller.signal,
        guard: () => {
          if (this.get(projectId).revision !== revision)
            throw Error("Project changed during brainstorming; response was not applied");
        },
        request: (feedback) => complete(snapshot, controller.signal, feedback),
        validate: (result) => {
          const candidate = S.normalize(result.spec, p.spec, { model: true, floors: this.floors(p) });
          const interpretations = S.interpretations(candidate, p.spec, result.decisions, text);
          return { summary: S.str(result.summary || "Draft proposal", 4000, "proposal summary"), candidate, interpretations };
        },
      });
      p = this.get(projectId);
      const { summary, candidate, interpretations } = repaired.value;
      p.proposal = {
        summary,
        spec: candidate,
        interpretations,
        basedOn: p.specRevision,
        recovery: repaired.recovery,
      };
      p.discussion.push({
        role: "assistant",
        text: p.proposal.summary,
        at: new Date().toISOString(),
      });
      delete p.lastPlanningError;
      delete p.lastPlanningRecovery;
      p.revision++;
      this.write(p);
      return this.view(projectId);
    } catch (e) {
      p = this.get(projectId);
      p.lastPlanningError = String(e.message).slice(0, 1000);
      if (e.recovery) p.lastPlanningRecovery = e.recovery;
      else delete p.lastPlanningRecovery;
      p.revision++;
      this.write(p);
      throw e;
    } finally {
      this.jobs.delete(projectId);
      this.changed();
    }
  }
  apply({ projectId, expectedRevision }) {
    return this.edit(projectId, expectedRevision, (p) => {
      if (!p.proposal || p.proposal.basedOn !== p.specRevision)
        throw Error("No current planning proposal to review");
      this.replace(p, p.proposal.spec);
    });
  }
  restore({ projectId, expectedRevision, specRevision }) {
    return this.edit(projectId, expectedRevision, (p) => {
      const old = p.history.find((h) => h.revision === specRevision);
      if (!old) throw Error("Historical specification not found");
      this.replace(p, structuredClone(old.spec));
    });
  }
  cancel(id) {
    this.jobs.get(id)?.abort(Error("Project brainstorming cancelled"));
    return { cancelled: this.jobs.has(id) };
  }
  makeTask({ chatId, expectedRevision }, tasks) {
    const chat = this.chat(chatId),
      p = this.get(chat.projectId);
    this.ensureIdle(p);
    if (p.revision !== expectedRevision || !S.accepted(p))
      throw Error(
        "Accept the current specification before creating its coding task",
      );
    if (p.plan && !require("./plan.cjs").accepted(p))
      throw Error(
        "Review and accept the milestone plan before creating its coding task",
      );
    const before = chat.taskRecord,
      history = chat.taskHistory;
    if (before) {
      try {
        this.assertExecution(chatId);
        return { taskId: before.id };
      } catch {}
      if (
        before.pending ||
        !p.bindings.some((b) => b.chatId === chatId && b.taskId === before.id)
      )
        throw Error("Recover the current task before replacing it");
      const repo = this.store.state.taskRepositories?.[before.id];
      if (repo && !["accepted", "discarded"].includes(repo.status))
        throw Error(
          "Review the current Git worktree before replacing its task",
        );
      chat.taskHistory = [...(history || []), before];
      delete chat.taskRecord;
    }
    try {
      const result = tasks.create({ chatId, ...S.taskInput(p.spec) });
      p.bindings.push({
        chatId,
        taskId: result.id,
        specRevision: p.specRevision,
        hash: p.acceptance.hash,
        taskHash: S.taskHash(result),
        requestId: chat.pendingCodingRequest?.id || null,
      });
      p.revision++;
      this.write(p);
      return { taskId: result.id };
    } catch (e) {
      if (before) chat.taskRecord = before;
      else delete chat.taskRecord;
      if (history) chat.taskHistory = history;
      else delete chat.taskHistory;
      this.store.save();
      throw e;
    }
  }
  assertExecution(chatId) {
    const c = this.chat(chatId);
    if (!c.projectId) return;
    const p = this.get(c.projectId),
      b = p.bindings.find(
        (b) => b.chatId === chatId && b.taskId === c.taskRecord?.id,
      );
    if (
      !S.accepted(p) ||
      !b ||
      b.specRevision !== p.specRevision ||
      b.hash !== p.acceptance.hash ||
      b.taskHash !== S.taskHash(c.taskRecord)
    )
      throw Error(
        "Review and accept the current project specification and its coding task before execution",
      );
  }
  readiness(chatId) {
    const c = this.chat(chatId);
    if (!c.projectId)
      return c.taskRecord
        ? null
        : {
            ready: false,
            step: "spec",
            reason: "Plan the project and define done before coding.",
          };
    try {
      const p = this.get(c.projectId);
      if (!S.accepted(p))
        return {
          ready: false,
          step: "spec",
          reason:
            "Review the project questions and accept its definition of done.",
        };
      if (!c.taskRecord)
        return {
          ready: false,
          step: "spec",
          reason: "Create the coding task from the accepted specification.",
        };
      this.assertExecution(chatId);
      return null;
    } catch (e) {
      return { ready: false, step: "spec", reason: e.message };
    }
  }
  close() {
    for (const job of this.jobs.values())
      job.abort(Error("Inferint is closing"));
  }
}
module.exports = { ProjectSpecs };
