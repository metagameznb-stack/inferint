"use strict";
// Portable project documents are data. Source grants, live tasks and current
// verification never become destination authority. Original receipts stay archived.
const fs = require("node:fs"),
  path = require("node:path");
const IO = require("../deployment/io.cjs"),
  S = require("../projects/spec.cjs");
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const { validateInput, reference } = require("../chat/attachments.cjs");
const RECORD = 2 * 1024 ** 2,
  EVIDENCE = 8 * 1024 ** 2;
function safe(value, depth = 0) {
  if (depth > 64) throw Error("Portable project nesting limit");
  if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      if (["__proto__", "prototype", "constructor"].includes(k))
        throw Error("Unsafe project key");
      safe(v, depth + 1);
    }
}
function currentPlan(p) {
  return (
    p.plan &&
    p.plan.specRevision === p.specRevision &&
    p.plan.specHash === S.hash(p.spec)
  );
}
function record(p, id) {
  safe(p);
  if (
    !UUID.test(id) ||
    p?.schema !== "inferint.project/1" ||
    p.id !== id ||
    !Number.isSafeInteger(p.revision) ||
    p.revision < 1 ||
    !Number.isSafeInteger(p.specRevision) ||
    p.specRevision < 1 ||
    !Array.isArray(p.inputs) ||
    !Array.isArray(p.history) ||
    !Array.isArray(p.bindings) ||
    typeof p.name !== "string" ||
    p.name.length > 150
  )
    throw Error("Invalid portable project record");
  for (const spec of [p.spec, ...p.history.map((h) => h.spec)])
    if (S.hash(S.normalize(spec, spec)) !== S.hash(spec))
      throw Error("Invalid portable specification");
  return p;
}
function descriptor(d, target, limit) {
  if (
    !d ||
    d.target !== target ||
    !IO.HASH.test(d.sha256) ||
    !Number.isSafeInteger(d.bytes) ||
    d.bytes < 0 ||
    d.bytes > limit
  )
    throw Error("Invalid portable project file");
}
function validate(m) {
  if (
    m?.schema !== "inferint.projects/1" ||
    !Array.isArray(m.entries) ||
    m.entries.length > 64
  )
    throw Error("Invalid portable project library");
  const ids = new Set();
  for (const e of m.entries) {
    if (!UUID.test(e.id) || ids.has(e.id))
      throw Error("Duplicate or invalid portable project ID");
    ids.add(e.id);
    descriptor(e.record, "project-data/" + e.id + ".json", RECORD);
    if (e.evidence)
      descriptor(e.evidence, "project-checks/" + e.id + ".json", EVIDENCE);
    if (!Array.isArray(e.attachments) || e.attachments.length > 128)
      throw Error("Invalid project sources");
    for (const a of e.attachments) {
      if (typeof a.source !== "string" || a.source.length > 32768)
        throw Error("Invalid project source reference");
      descriptor(a, "project-files/" + a.sha256, 2 * 1024 ** 3);
      if (a.ref) {
        validateInput({ text: "", attachments: [a.ref] });
        if (a.ref.sha256 !== a.sha256 || a.ref.bytes !== a.bytes)
          throw Error("Project source reference changed");
      }
    }
    if (!Array.isArray(e.archived || []) || (e.archived || []).length > 256)
      throw Error("Invalid imported project history");
    for (const a of e.archived || []) {
      IO.relative(a.name);
      descriptor(
        a,
        "project-history/" + e.id + "/" + a.name,
        a.name.endsWith(".json") ? EVIDENCE : 2 * 1024 ** 3,
      );
    }
  }
  return m;
}
function files(m) {
  validate(m);
  return m.entries.flatMap((e) => [
    e.record,
    ...(e.evidence ? [e.evidence] : []),
    ...e.attachments,
    ...(e.archived || []),
  ]);
}
// Each project's sources/archive are separate durable copies. Shared payload
// hashes deduplicate the package, but do not reduce destination copy requirements.
function materializationBytes(m) {
  validate(m);
  return m.entries.reduce(
    (n, e) =>
      n +
      RECORD +
      [
        ...new Map(
          [
            e.record,
            ...(e.evidence ? [e.evidence] : []),
            ...e.attachments,
            ...(e.archived || []),
          ].map((d) => [d.target, d]),
        ).values(),
      ].reduce((sum, d) => sum + d.bytes, 0),
    0,
  );
}
async function capture(root, ids = null, { signal, chats = [] } = {}) {
  signal?.throwIfAborted();
  await IO.ancestors(path.join(root, "projects"));
  const directory = path.join(root, "projects"),
    sources = [],
    entries = [];
  let names = ids;
  if (!names) {
    names = fs.existsSync(directory)
      ? (await IO.walk(directory, { maxFiles: 64, signal })).map((f) => {
          if (!UUID.test(f.name.slice(0, -5)) || !f.name.endsWith(".json"))
            throw Error("Unexpected project library entry");
          return f.name.slice(0, -5);
        })
      : [];
  }
  const add = async (source, target, limit) => {
    const stat = await IO.plain(source);
    if (stat.size > limit)
      throw Error("Portable project file exceeds its budget");
    const d = { target, ...(await IO.digest(source, { signal })) };
    sources.push({ source, ...d });
    return d;
  };
  for (const id of new Set(names)) {
    signal?.throwIfAborted();
    if (!UUID.test(id)) throw Error("Invalid source project ID");
    const source = path.join(directory, id + ".json");
    const p = record(await IO.json(source, RECORD), id);
    const e = {
      id,
      record: await add(source, "project-data/" + id + ".json", RECORD),
      attachments: [],
      archived: [],
    };
    const evidence = path.join(root, "project-evidence", id + ".json");
    if (fs.existsSync(evidence))
      e.evidence = await add(
        evidence,
        "project-checks/" + id + ".json",
        EVIDENCE,
      );
    for (const input of p.inputs)
      for (const a of input.attachments || []) {
        let file = a.path;
        const ported = sourceFiles(p, root).find(
          (row) =>
            a.id &&
            row.ref?.id === a.id &&
            row.ref.sha256 === a.sha256 &&
            row.ref.bytes === a.bytes,
        );
        if (ported) file = ported.path;
        if (!file && a.id) {
          const stored = chats
            .find((c) => c.id === input.chatId)
            ?.attachments?.find(
              (r) =>
                r.id === a.id && r.sha256 === a.sha256 && r.bytes === a.bytes,
            );
          file = stored?.path;
          if (file) {
            const relative = path.relative(root, file);
            if (!/^(chat-inputs|session-attachments)[\\/]/.test(relative))
              throw Error(
                "Project source is outside managed attachment storage",
              );
            file = IO.inside(root, relative.split(path.sep).join("/"));
          }
        }
        if (typeof file !== "string")
          throw Error(
            "A submitted project source is missing; restore its original attachment before exporting",
          );
        if (e.attachments.some((x) => x.source === file && x.ref?.id === a.id))
          continue;
        if ((await IO.plain(file)).size > 2 * 1024 ** 3)
          throw Error("Project source exceeds 2 GiB");
        const h = await IO.digest(file, { signal });
        let ref;
        if (a.id) {
          ref = reference(a);
          validateInput({ text: "", attachments: [ref] });
          if (h.sha256 !== ref.sha256 || h.bytes !== ref.bytes)
            throw Error("Submitted project source changed");
        }
        e.attachments.push({
          source: file,
          ...(ref ? { ref } : {}),
          ...(await add(file, "project-files/" + h.sha256, 2 * 1024 ** 3)),
        });
      }
    if (p.portability?.archive) {
      if (p.portability.archive !== "project-imports/" + id)
        throw Error("Invalid project archive reference");
      for (const f of await IO.walk(IO.inside(root, p.portability.archive), {
        maxFiles: 256,
      }))
        e.archived.push({
          name: f.name,
          ...(await add(
            f.file,
            "project-history/" + id + "/" + f.name,
            f.name.endsWith(".json") ? EVIDENCE : 2 * 1024 ** 3,
          )),
        });
    }
    entries.push(e);
  }
  const manifest = validate({ schema: "inferint.projects/1", entries });
  return { manifest, sources };
}
function sourceFiles(p, root) {
  const rows = p.portability?.sources || [];
  if (!Array.isArray(rows) || rows.length > 128)
    throw Error("Invalid restored project sources");
  return rows.map((row) => {
    const expected = "session-attachments/" + p.id + "/" + row.sha256;
    if (
      row.path !== expected ||
      !IO.HASH.test(row.sha256) ||
      !Number.isSafeInteger(row.bytes) ||
      row.bytes < 0 ||
      row.bytes > 2 * 1024 ** 3
    )
      throw Error("Invalid restored project source path");
    if (row.ref) {
      validateInput({ text: "", attachments: [row.ref] });
      if (row.ref.sha256 !== row.sha256 || row.ref.bytes !== row.bytes)
        throw Error("Invalid restored source identity");
    }
    return { ...row, path: IO.inside(root, expected) };
  });
}
async function checked(d, sourceFor) {
  const source = sourceFor(d),
    actual = await IO.digest(source);
  if (actual.bytes !== d.bytes || actual.sha256 !== d.sha256)
    throw Error("Portable project payload missing or corrupt");
  return source;
}
async function put(source, target, expected, created) {
  await IO.ancestors(target);
  if (fs.existsSync(target)) {
    const h = await IO.digest(target);
    if (h.sha256 !== expected.sha256 || h.bytes !== expected.bytes)
      throw Error("Existing portable artifact differs; no overwrite attempted");
  } else {
    await IO.copy(source, target, { expected });
    created.push(target);
  }
}
async function restore({
  manifest,
  root,
  namespace,
  sourceFor,
  chatIds = new Map(),
  created = [],
}) {
  validate(manifest);
  // Validate all payloads before creating any destination project.
  const sources = new Map();
  for (const d of files(manifest))
    sources.set(d.target, await checked(d, sourceFor));
  const prepared = [];
  for (const e of manifest.entries) {
    const p = record(await IO.json(sources.get(e.record.target), RECORD), e.id);
    if (currentPlan(p))
      require("../projects/plan.cjs").normalize(p.plan.definition, p.spec);
    if (e.evidence) {
      const l = await IO.json(sources.get(e.evidence.target), EVIDENCE);
      safe(l);
      if (l.schema !== "inferint.project-evidence/1" || l.projectId !== e.id)
        throw Error("Invalid archived project evidence");
    }
    prepared.push({ e, p });
  }
  const map = new Map(),
    directory = path.join(root, "projects");
  await IO.ancestors(directory);
  await fs.promises.mkdir(directory, { recursive: true });
  map.sourceFiles = new Map();
  let count = fs
    .readdirSync(directory)
    .filter((n) => UUID.test(n.slice(0, -5)) && n.endsWith(".json")).length;
  for (const { e, p } of prepared) {
    const contentHash = IO.hash({
      record: e.record.sha256,
      evidence: e.evidence?.sha256 || null,
      sources: e.attachments
        .map((a) => [
          a.sha256,
          a.bytes,
          a.ref ? [a.ref.id, a.ref.name, a.ref.kind, a.ref.mime] : null,
        ])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      history: (e.archived || [])
        .map((a) => [a.name, a.sha256, a.bytes])
        .sort((a, b) => a[0].localeCompare(b[0])),
    });
    const key = IO.hash(namespace + ":" + e.id + ":" + contentHash);
    let id,
      target,
      reused = false;
    for (let n = 0; n < 128; n++) {
      id = IO.uuid(namespace, "project:" + e.id + ":" + contentHash + ":" + n);
      target = path.join(directory, id + ".json");
      if (!fs.existsSync(target)) break;
      const existing = await IO.json(target, RECORD);
      if (existing.portability?.importKey === key) {
        record(existing, id);
        map.sourceFiles.set(e.id, sourceFiles(existing, root));
        reused = true;
        break;
      }
      if (n === 127) throw Error("Project ID collision budget exceeded");
    }
    map.set(e.id, id);
    if (reused) continue;
    if (++count > 64)
      throw Error(
        "Destination project library is full; no existing project was overwritten",
      );
    const archive = path.join(root, "project-imports", id);
    await put(
      sources.get(e.record.target),
      path.join(archive, "record.json"),
      e.record,
      created,
    );
    if (e.evidence)
      await put(
        sources.get(e.evidence.target),
        path.join(archive, "checks.json"),
        e.evidence,
        created,
      );
    for (const a of e.archived || [])
      await put(
        sources.get(a.target),
        IO.inside(path.join(archive, "previous"), a.name),
        a,
        created,
      );
    const attachmentMap = new Map(),
      restoredSources = [];
    for (const a of e.attachments) {
      const relative = "session-attachments/" + id + "/" + a.sha256,
        out = IO.inside(root, relative);
      await put(sources.get(a.target), out, a, created);
      attachmentMap.set(a.source, out);
      restoredSources.push({
        path: relative,
        sha256: a.sha256,
        bytes: a.bytes,
        ...(a.ref ? { ref: a.ref } : {}),
      });
    }
    const inputs = structuredClone(p.inputs);
    for (const input of inputs) {
      input.sourceChatId = input.chatId;
      input.chatId = chatIds.get(input.chatId) || null;
      for (const a of input.attachments || [])
        if (attachmentMap.has(a.path)) a.path = attachmentMap.get(a.path);
    }
    const next = {
      schema: p.schema,
      id,
      name: p.name,
      revision: p.revision + 1,
      specRevision: p.specRevision,
      spec: p.spec,
      history: p.history,
      inputs,
      discussion: p.discussion || [],
      proposal: null,
      acceptance: null,
      bindings: [],
      memoryBindings: [],
      evidenceRequired: true,
      created: p.created,
      portability: {
        schema: "inferint.project-import/1",
        sourceId: e.id,
        sourceHash: e.record.sha256,
        contentHash,
        importKey: key,
        message:
          "Imported project: review the specification and milestones, approve a destination workspace and rerun checks. Previous progress and receipts are historical.",
        previousAcceptance: p.acceptance || null,
        progress: p.plan?.progress || {},
        run: p.run || null,
        archive: "project-imports/" + id,
        checksArchived: !!e.evidence,
        sources: restoredSources,
      },
    };
    map.sourceFiles.set(e.id, sourceFiles(next, root));
    if (currentPlan(p))
      next.plan = { ...p.plan, acceptance: null, progress: {} };
    if (Buffer.byteLength(JSON.stringify(next, null, 2)) > RECORD)
      throw Error("Imported project exceeds its budget");
    await IO.ancestors(target);
    IO.atomic(target, next);
    created.push(target);
  }
  return map;
}
function bindChat(chat, map) {
  if (!chat.projectId) return null;
  const sourceId = chat.projectId,
    id = map.get(sourceId);
  const message = id
    ? "Project restored as documents and historical evidence. Review it and approve a new destination task/workspace before coding."
    : "The source project was not included. Its task is archived; attach or create a project before coding.";
  chat.projectRestore = {
    status: id ? "review-required" : "missing",
    sourceProjectId: sourceId,
    message,
    ...(chat.taskRecord ? { task: chat.taskRecord } : {}),
  };
  delete chat.taskRecord;
  delete chat.pendingCodingRequest;
  delete chat.runtimeExecution;
  if (id) {
    chat.projectId = id;
    for (const row of map.sourceFiles?.get(sourceId) || []) {
      if (!row.ref) continue;
      chat.attachments ||= [];
      const existing = chat.attachments.find((a) => a.id === row.ref.id);
      if (
        existing &&
        (existing.sha256 !== row.sha256 || existing.bytes !== row.bytes)
      )
        throw Error("Conflicting imported project source identity");
      if (existing) existing.path = row.path;
      else
        chat.attachments.push({
          schema: "inferint.chat-attachment/1",
          ...row.ref,
          path: row.path,
          created: new Date().toISOString(),
        });
    }
  } else delete chat.projectId;
  return message;
}
module.exports = {
  capture,
  validate,
  files,
  restore,
  bindChat,
  record,
  materializationBytes,
};
