"use strict";
// Rebuildable, local source metadata. Authority comes only from resolve(), which
// binds each request to the current locally approved task/worktree and policy.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { hash } = require("../../tasks/service.cjs"),
  { Parser } = require("./parser.cjs"),
  { RECIPE } = require("./analyze.cjs");
// Derived metadata is compact JSON: whitespace must not consume the cache budget.
// The exclusive temporary file and rename keep interrupted rebuilds replaceable.
function atomicCache(file, value) {
  const temporary = file + "." + crypto.randomUUID() + ".tmp";
  try {
    const fd = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(value));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
const extensions = new Set(
  ".js .jsx .mjs .cjs .ts .tsx .mts .cts .py .pyi .json .md .txt .toml .yaml .yml .html .css .scss .sql .go .rs .cs .cpp .c .h .sh".split(
    " ",
  ),
);
const secretDirs = new Set([
  ".git",
  ".codex",
  ".agents",
  ".aws",
  ".ssh",
  ".azure",
  "node_modules",
  ".venv",
  "dist",
  "build",
  "coverage",
  ".cache",
]);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex"),
  normal = (s) => {
    if (
      typeof s !== "string" ||
      !s ||
      s.length > 240 ||
      /^[\\/]|[:\x00-\x1f]/.test(s)
    )
      throw Error("Use a relative indexed path");
    s = s.replaceAll("\\", "/");
    if (s.split("/").some((p) => !p || p === ".." || p === "."))
      throw Error("Invalid indexed path");
    return s;
  };
function role(p) {
  return /(?:^|\/)(?:test|tests)\/|[.]test[.]|[.]spec[.]/i.test(p)
    ? "test"
    : /(?:^|\/)schemas?\/|[.]schema[.]/i.test(p)
      ? "schema"
      : /\.(md|txt)$/.test(p)
        ? "documentation"
        : /\.(json|toml|ya?ml)$/.test(p)
          ? "configuration"
          : /(?:^|\/)(?:main|index|server|app|cli|__main__)[.]/.test(p)
            ? "entry candidate"
            : "source";
}
function eligible(p) {
  p = normal(p);
  const parts = p.toLowerCase().split("/");
  return (
    !parts.some(
      (s) =>
        secretDirs.has(s) ||
        s === ".env" ||
        s.startsWith(".env.") ||
        s.startsWith("desktop-data"),
    ) &&
    !/^(?:credentials|secrets|state|accounts)\.(?:json|ya?ml)$|^id_(?:rsa|ed25519)$|^\.npmrc$/i.test(
      parts.at(-1),
    ) &&
    extensions.has(path.posix.extname(p).toLowerCase())
  );
}
function validRow(r) {
  return (
    r &&
    eligible(r.path) &&
    /^[a-f0-9]{64}$/.test(r.sha256) &&
    ["javascript", "typescript", "python", "text"].includes(r.language) &&
    ["syntax", "lexical", "lexical-fallback", "lexical-limited"].includes(
      r.mode,
    ) &&
    Array.isArray(r.definitions) &&
    r.definitions.length <= 128 &&
    r.definitions.every(
      (d) =>
        typeof d.name === "string" &&
        d.name.length <= 120 &&
        Number.isInteger(d.line) &&
        d.line > 0,
    ) &&
    Array.isArray(r.imports) &&
    r.imports.length <= 128 &&
    r.imports.every(
      (i) =>
        typeof i.source === "string" &&
        i.source.length <= 240 &&
        typeof i.local === "string" &&
        Number.isInteger(i.line),
    ) &&
    Array.isArray(r.references) &&
    r.references.length <= 1024 &&
    r.references.every(
      (v) =>
        typeof v.name === "string" &&
        v.name.length <= 120 &&
        Number.isInteger(v.line) &&
        v.line > 0,
    )
  );
}
function target(from, source, language, paths) {
  if (typeof source !== "string" || source.length > 240) return null;
  let stem;
  if (language === "python") {
    const dots = /^\.+/.exec(source)?.[0].length || 0;
    stem = dots
      ? path.posix.join(
          path.posix.dirname(from),
          ...Array(dots - 1).fill(".."),
          source.slice(dots).replaceAll(".", "/"),
        )
      : source.replaceAll(".", "/");
  } else {
    if (!source.startsWith(".")) return null;
    stem = path.posix.join(path.posix.dirname(from), source);
  }
  if (stem === ".." || stem.startsWith("../") || path.posix.isAbsolute(stem))
    return null;
  const variants =
    language === "python"
      ? [stem + ".py", stem + ".pyi", stem + "/__init__.py"]
      : [
          stem,
          ...[".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"].map(
            (e) => stem + e,
          ),
          ...[/\.m?js$/.test(stem) ? stem.replace(/\.m?js$/, ".ts") : ""],
          ...[".js", ".ts", ".tsx", ".cjs"].map((e) => stem + "/index" + e),
        ];
  return variants.find((p) => paths.has(p)) || null;
}
class ProjectCode {
  constructor({
    root,
    resolve,
    projects = null,
    onUpdate = () => {},
    parser = new Parser(),
    watch = true,
    onFileChanged = () => {},
    memoryAvailable = () => require("node:os").freemem(),
  }) {
    Object.assign(this, {
      resolve,
      projects,
      onUpdate,
      parser,
      watch,
      onFileChanged,
      memoryAvailable,
    });
    this.root = path.join(root, "project-code");
    fs.mkdirSync(this.root, { recursive: true });
    this.checkRoot();
    this.sessions = new Map();
    this.closed = false;
  }
  checkRoot() {
    if (fs.lstatSync(this.root).isSymbolicLink())
      throw Error("Linked source-cache storage is unavailable");
  }
  async scope(chatId, signal) {
    if (this.closed) throw Error("Project mapping is closed");
    let c;
    try {
      c = await this.resolve(chatId, signal);
    } catch (error) {
      for (const [id, s] of this.sessions)
        if (s.chatId === chatId) {
          this.dispose(s);
          this.sessions.delete(id);
        }
      throw error;
    }
    if (!c.projectId || c.workspace.config.projectMap !== true)
      throw Error("Enable project mapping in the approved coding setup first");
    const id = hash({
      recipe: RECIPE,
      projectId: c.projectId,
      taskId: c.taskId,
      root: c.workspace.root,
      approval: c.workspace.config.approval?.revision,
      repository: c.workspace.config.repository || null,
    });
    let s = this.sessions.get(id);
    if (!s) {
      for (const [key, old] of this.sessions)
        if (old.chatId === chatId && key !== id && !old.job) {
          this.dispose(old);
          this.sessions.delete(key);
        }
      if (this.sessions.size >= 4) {
        const old = [...this.sessions.values()].find((v) => !v.job);
        if (!old) throw Error("Source mapping capacity reached");
        this.dispose(old);
        this.sessions.delete(old.id);
      }
      s = {
        id,
        chatId,
        c,
        rows: [],
        sources: new Map(),
        reports: [],
        status: "not-built",
        stale: true,
        epoch: 0,
        hasBaseline: false,
        parses: 0,
      };
      this.checkRoot();
      const file = path.join(this.root, id + ".json");
      try {
        const stat = fs.lstatSync(file);
        if (
          stat.isSymbolicLink() ||
          !stat.isFile() ||
          stat.nlink !== 1 ||
          stat.size > 8 * 1024 ** 2
        )
          throw Error();
        const saved = JSON.parse(fs.readFileSync(file));
        if (
          saved.recipe === RECIPE &&
          saved.scope === id &&
          Array.isArray(saved.rows) &&
          saved.rows.length <= 512 &&
          saved.rows.every(validRow)
        ) {
          s.rows = saved.rows;
          s.savedStamp = saved.stamp;
          if (Array.isArray(saved.reports))
            s.reports = saved.reports
              .slice(0, 12)
              .filter(
                (r) =>
                  r &&
                  typeof r.path === "string" &&
                  Array.isArray(r.names) &&
                  r.names.every(
                    (n) => typeof n === "string" && n.length <= 120,
                  ) &&
                  Array.isArray(r.locations) &&
                  r.locations.length <= 12,
              );
          s.hasBaseline = true;
        }
      } catch {}
      this.sessions.set(id, s);
      this.watchScope(s);
    }
    s.c = c;
    return s;
  }
  watchScope(s) {
    if (!this.watch) return;
    const change = (_event, name) => {
      try {
        if (name) {
          const p = normal(String(name));
          const excluded = path
            .relative(s.c.workspace.root, s.c.workspace.dataRoot)
            .replaceAll("\\", "/");
          if (
            excluded &&
            !excluded.startsWith("../") &&
            (p === excluded || p.startsWith(excluded + "/"))
          )
            return;
          if (
            p
              .toLowerCase()
              .split("/")
              .some((v) => secretDirs.has(v) || v.startsWith("desktop-data"))
          )
            return;
          if (path.posix.extname(p) && !eligible(p)) return;
        }
      } catch {
        return;
      }
      // UA-A02 stage 4: real detection site for file.changed. This watcher is
      // the host-side source of truth for workspace edits; the producer and the
      // registry coalesce bursts (debounce/dedupe/rate-limit), and the host —
      // never this payload — decides what fires. Best-effort: a failing
      // observation never breaks the watch or the refresh.
      try {
        this.onFileChanged({
          root: s.c.workspace.root,
          path: name ? normal(String(name)) : null,
        });
      } catch {}
      this.invalidate(s);
      clearTimeout(s.timer);
      s.timer = setTimeout(() => {
        this.refresh(s.chatId).catch(() => {});
      }, 300);
      s.timer.unref?.();
    };
    try {
      s.watcher = fs.watch(s.c.workspace.root, { recursive: true }, change);
      s.watchCoverage = "recursive hints";
    } catch {
      try {
        s.watcher = fs.watch(s.c.workspace.root, change);
        s.watchCoverage = "root hints; nested changes reconciled on read";
      } catch {
        s.watchCoverage = "reconcile on read";
      }
    }
    s.watcher?.on("error", () => {
      s.watchCoverage = "reconcile on read";
      this.invalidate(s);
    });
  }
  invalidate(s) {
    this.memory?.invalidate(s.chatId);
    this.checks?.invalidate(s.chatId);
    s.stale = true;
    s.epoch++;
    s.status = "stale";
    this.onUpdate();
  }
  async batch(workspace) {
    const all = await workspace.files(),
      selected = [];
    let excluded = 0;
    for (const raw of all) {
      try {
        const name = normal(raw);
        if (eligible(name)) selected.push(name);
        else excluded++;
      } catch {
        excluded++;
      }
    }
    selected.sort(
      (a, b) =>
        Number(!/\.(?:[cm]?[jt]sx?|pyi?)$/.test(a)) -
          Number(!/\.(?:[cm]?[jt]sx?|pyi?)$/.test(b)) || a.localeCompare(b),
    );
    const paths = selected.slice(0, 512);
    let batch;
    if (workspace.nativeFiles)
      batch =
        await require("../../execution/native-files.cjs").projectOperation(
          workspace,
          "index",
          { paths },
        );
    else {
      batch = { rows: [], skipped: [], limited: false, scannedBytes: 0 };
      for (const p of paths) {
        workspace.signal?.throwIfAborted();
        if (batch.scannedBytes >= 16 * 1024 ** 2) {
          batch.limited = true;
          break;
        }
        try {
          const row = await workspace.read(p),
            size = Buffer.byteLength(row.content);
          batch.scannedBytes += size;
          if (sha(Buffer.from(row.content)) !== row.sha256)
            throw Error("Source is not valid UTF-8 text");
          if (size > 512 * 1024 || batch.scannedBytes > 16 * 1024 ** 2) {
            batch.limited = true;
            batch.skipped.push({ path: p, reason: "Index text budget" });
            continue;
          }
          batch.rows.push({ ...row, path: p });
        } catch {
          batch.skipped.push({
            path: p,
            reason: "Not a readable bounded regular UTF-8 file",
          });
        }
      }
    }
    batch.rows = batch.rows.map((r) => ({ ...r, path: normal(r.path) }));
    for (const row of batch.rows)
      if (sha(Buffer.from(row.content)) !== row.sha256)
        throw Error("Source receipt hash mismatch");
    return {
      ...batch,
      eligible: selected.length,
      excluded,
      total: all.length,
      limited: batch.limited || selected.length > 512,
    };
  }
  async refresh(chatId, signal) {
    const s = await this.scope(chatId, signal);
    if (s.job) return s.job;
    s.status = "indexing";
    this.onUpdate();
    const c = s.c;
    s.controller = new AbortController();
    c.workspace.signal = AbortSignal.any([
      s.controller.signal,
      ...(c.workspace.signal ? [c.workspace.signal] : []),
    ]);
    s.job = (async () => {
      if (this.memoryAvailable() < 256 * 1024 ** 2) {
        const error = Error(
          "Project mapping deferred while free local memory is below 256 MiB",
        );
        error.code = "PROJECT_CODE_DEFERRED";
        throw error;
      }
      const epoch = s.epoch,
        batch = await this.batch(c.workspace),
        old = new Map(s.rows.map((r) => [r.path, r]));
      const dirty = batch.rows.filter(
          (r) => old.get(r.path)?.sha256 !== r.sha256,
        ),
        parsed = dirty.length
          ? await this.parser.parse(dirty, c.workspace.signal)
          : [];
      const analyses = new Map(parsed.map((r) => [r.path, r]));
      let rows = [],
        bytes = 0;
      for (const source of batch.rows) {
        let row = analyses.get(source.path) || old.get(source.path);
        if (!row) continue;
        if (bytes + Buffer.byteLength(JSON.stringify(row)) > 5.5 * 1024 ** 2) {
          batch.limited = true;
          row = {
            path: source.path,
            sha256: source.sha256,
            language: row.language,
            mode: "lexical-limited",
            definitions: [],
            imports: [],
            references: [],
            truncated: true,
            indexLimited: true,
          };
        }
        bytes += Buffer.byteLength(JSON.stringify(row));
        rows.push(row);
      }
      if (epoch !== s.epoch) {
        s.status = "stale";
        const error = Error(
          "Source changed during mapping; retry after the edit settles",
        );
        error.code = "PROJECT_CODE_CHANGED";
        throw error;
      }
      s.parses += dirty.length;
      // Validate the workspace/approval again after asynchronous parsing.
      const current = await this.scope(chatId, signal);
      if (current.id !== s.id) throw Error("Project mapping scope changed");
      const sources = new Map(batch.rows.map((r) => [r.path, r])),
        generation = hash(batch.rows.map((r) => [r.path, r.sha256]));
      const paths = new Set(sources.keys());
      for (const row of rows)
        for (const imp of row.imports)
          imp.target = target(row.path, imp.source, row.language, paths);
      const before = s.rows;
      const hadBaseline = s.hasBaseline;
      s.rows = rows;
      s.sources = sources;
      s.generation = generation;
      s.hasBaseline = true;
      s.stale = false;
      s.status = "ready";
      s.coverage = {
        total: batch.total,
        eligible: batch.eligible,
        indexed: rows.length,
        syntax: rows.filter((r) => r.mode === "syntax").length,
        lexical: rows.filter((r) => r.mode !== "syntax").length,
        excluded: batch.excluded,
        skipped: batch.skipped.slice(0, 20),
        limited:
          batch.limited ||
          batch.skipped.length > 0 ||
          rows.some((r) => r.truncated) ||
          batch.rows.length !== rows.length,
        truncatedSyntax: rows.filter((r) => r.truncated).length,
        scannedBytes: batch.scannedBytes,
        watch: s.watchCoverage,
      };
      if (hadBaseline) {
        const previous = new Map(before.map((r) => [r.path, r]));
        const changed = [
          ...new Set([...previous.keys(), ...sources.keys()]),
        ].filter((p) => previous.get(p)?.sha256 !== sources.get(p)?.sha256);
        s.coverage.changedFiles = changed.length;
        s.coverage.changedReportsLimited = changed.length > 6;
        for (const p of changed.slice(0, 6))
          this.makeReport(s, p, previous.get(p));
      }
      this.saveCache(s);
      this.memory?.changed(s);
      this.onUpdate();
      return s;
    })()
      .catch((e) => {
        s.stale = true;
        s.status =
          e.code === "PROJECT_CODE_DEFERRED" ? "deferred" : "unavailable";
        s.error = String(e.message).slice(0, 300);
        throw e;
      })
      .finally(() => {
        s.job = null;
        this.onUpdate();
      });
    return s.job;
  }
  summary(s) {
    const result = {
      scope: s.id,
      generation: s.generation,
      status: s.status,
      coverage: s.coverage,
      guide: {
        entryCandidates: s.rows
          .filter((r) => role(r.path) === "entry candidate")
          .map((r) => r.path)
          .slice(0, 12),
        tests: s.rows
          .filter((r) => role(r.path) === "test")
          .map((r) => r.path)
          .slice(0, 12),
        configuration: s.rows
          .filter((r) => ["configuration", "schema"].includes(role(r.path)))
          .map((r) => r.path)
          .slice(0, 12),
        documentation: s.rows
          .filter((r) => role(r.path) === "documentation")
          .map((r) => r.path)
          .slice(0, 12),
        folders: [
          ...new Set(s.rows.map((r) => path.posix.dirname(r.path))),
        ].slice(0, 20),
      },
      parsedFiles: s.parses,
      files: s.rows.slice(0, 40).map((r) => ({
        path: r.path,
        sha256: r.sha256,
        language: r.language,
        role: role(r.path),
        mode: r.mode,
        definitions: r.definitions
          .slice(0, 3)
          .map((d) => ({ name: d.name, line: d.line, kind: d.kind })),
        imports: r.imports
          .slice(0, 3)
          .map((i) => ({ source: i.source, target: i.target })),
      })),
      filesTruncated: s.rows.length > 40,
      recentChanges: s.reports.slice(0, 2).map((r) => ({
        id: r.id,
        path: r.path,
        change: r.change,
        stale: r.generation !== s.generation,
        locations: r.locations.slice(0, 3),
      })),
      notice:
        "Static source map. Resolved imports are path matches, not runtime/type proofs. Other references are possible matches. Read current source before editing.",
    };
    while (JSON.stringify(result).length > 12000) {
      if (result.files.length) {
        result.files.pop();
        result.filesTruncated = true;
        continue;
      }
      const list = Object.values(result.guide).find((v) => v.length);
      if (list) {
        list.pop();
        continue;
      }
      if (result.recentChanges.length) {
        result.recentChanges.pop();
        continue;
      }
      if (result.coverage.skipped.length) {
        result.coverage = {
          ...result.coverage,
          skipped: result.coverage.skipped.slice(0, -1),
        };
        continue;
      }
      break;
    }
    return result;
  }
  match(s, p, line, kind, reason) {
    const row = s.sources.get(p);
    if (!row) return null;
    const text = row.content.split(/\r?\n/)[line - 1] || "";
    return {
      path: p,
      line,
      sha256: row.sha256,
      kind,
      reason,
      text: text.slice(0, 240),
    };
  }
  references(s, query) {
    if (typeof query !== "string" || !query.trim() || query.length > 200)
      throw Error("Enter a symbol or literal text under 200 characters");
    query = query.trim();
    const matches = [],
      seen = new Set(),
      add = (r) => {
        if (!r || matches.length >= 40) return;
        const key = r.path + ":" + r.line;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push(r);
        }
      };
    const definitions = s.rows
        .flatMap((r) =>
          r.definitions
            .filter((d) => d.name === query)
            .map((d) =>
              this.match(
                s,
                r.path,
                d.line,
                "declaration",
                "Parsed declaration",
              ),
            ),
        )
        .filter(Boolean),
      targets = new Set(definitions.map((d) => d.path));
    for (const row of s.rows) {
      for (const imp of row.imports)
        if (imp.target && (imp.imported === query || targets.has(imp.target))) {
          add(
            this.match(
              s,
              row.path,
              imp.line,
              "resolved-import",
              "Static local import path: " + imp.target,
            ),
          );
          for (const ref of row.references)
            if (ref.name === imp.local)
              add(
                this.match(
                  s,
                  row.path,
                  ref.line,
                  "possible-reference",
                  "Occurrence of import alias " +
                    imp.local +
                    "; shadowing/runtime dispatch unverified",
                ),
              );
        }
      for (const ref of row.references)
        if (ref.name === query)
          add(
            this.match(
              s,
              row.path,
              ref.line,
              row.mode === "syntax"
                ? ref.kind === "call"
                  ? "possible-call"
                  : "possible-reference"
                : "possible-text",
              row.mode === "syntax"
                ? "Parsed name occurrence; semantic binding unverified"
                : "Literal text candidate; syntax analysis is unavailable for this file",
            ),
          );
    }
    for (const row of s.sources.values()) {
      const lines = row.content.split(/\r?\n/);
      for (let i = 0; i < lines.length && matches.length < 40; i++)
        if (lines[i].includes(query))
          add(
            this.match(
              s,
              row.path,
              i + 1,
              "possible-text",
              "Literal text match in code, tests, configuration or documentation",
            ),
          );
    }
    return {
      scope: s.id,
      generation: s.generation,
      query,
      definitions: definitions.slice(0, 20),
      matches,
      truncated: matches.length === 40 || definitions.length > 20,
      coverage: s.coverage,
    };
  }
  makeReport(s, p, before) {
    const row = s.rows.find((r) => r.path === p),
      source = s.sources.get(p);
    const names = [
      ...new Set(
        [...(before?.definitions || []), ...(row?.definitions || [])].map(
          (d) => d.name,
        ),
      ),
    ];
    if (!names.length)
      names.push(
        ...[
          ...new Set(
            (row?.references || before?.references || []).map((r) => r.name),
          ),
        ]
          .filter(
            (n) =>
              !new Set([
                "const",
                "let",
                "function",
                "return",
                "import",
                "from",
                "export",
                "true",
                "false",
              ]).has(n),
          )
          .slice(0, 12),
      );
    const locations = [],
      seen = new Set();
    for (const imp of row?.imports || [])
      if (imp.target && imp.target !== p && locations.length < 12) {
        const definition = s.rows
          .find((r) => r.path === imp.target)
          ?.definitions.find((d) => d.name === imp.imported);
        const item = this.match(
          s,
          imp.target,
          definition?.line || 1,
          "resolved-dependency",
          "The changed file imports this module",
        );
        if (item) {
          seen.add(item.path + ":" + item.line);
          locations.push(item);
        }
      }
    for (const other of s.rows)
      for (const imp of other.imports)
        if (
          imp.target === p ||
          target(other.path, imp.source, other.language, new Set([p])) === p
        ) {
          const key = other.path + ":" + imp.line;
          if (!seen.has(key)) {
            seen.add(key);
            locations.push(
              this.match(
                s,
                other.path,
                imp.line,
                source ? "resolved-import" : "broken-import",
                source
                  ? "This file imports the changed module"
                  : "This import path matched the deleted module; review it",
              ),
            );
          }
        }
    const needles = new Set(names.slice(0, 12));
    for (const other of s.rows) {
      if (other.path === p) continue;
      const aliases = new Set(
        other.imports
          .filter(
            (i) =>
              i.target === p ||
              target(other.path, i.source, other.language, new Set([p])) === p,
          )
          .map((i) => i.local),
      );
      for (const ref of other.references) {
        const key = other.path + ":" + ref.line;
        if (
          (needles.has(ref.name) || aliases.has(ref.name)) &&
          !seen.has(key) &&
          locations.length < 12
        ) {
          seen.add(key);
          locations.push(
            this.match(
              s,
              other.path,
              ref.line,
              "possible-reference",
              "Parsed occurrence of a changed name; semantic binding unverified",
            ),
          );
        }
      }
    }
    for (const other of s.sources.values()) {
      if (other.path === p || locations.length >= 12) continue;
      const lines = other.content.split(/\r?\n/);
      for (let i = 0; i < lines.length && locations.length < 12; i++) {
        const key = other.path + ":" + (i + 1);
        if (!seen.has(key) && [...needles].some((n) => lines[i].includes(n))) {
          seen.add(key);
          locations.push(
            this.match(
              s,
              other.path,
              i + 1,
              "possible-text",
              "Possible related code, test, configuration, schema or documentation",
            ),
          );
        }
      }
    }
    const report = {
      id: hash({ scope: s.id, generation: s.generation, path: p, names }),
      path: p,
      sha256: source?.sha256 || null,
      stepId: s.c.stepId || null,
      generation: s.generation,
      change: source ? (before ? "modified" : "added") : "deleted",
      names: names.slice(0, 12),
      locations: locations.filter(Boolean).slice(0, 12),
      notice:
        "Possible follow-up locations. Review before changing anything; request a scope amendment when needed.",
    };
    s.reports = s.reports.filter((r) => r.path !== p);
    s.reports.unshift(report);
    s.reports = s.reports.slice(0, 12);
    return report;
  }
  async act(chatId, action, args = {}, origin = "model", signal) {
    if (["memory-search", "memory-status"].includes(action)) {
      if (!this.memory) throw Error("Project memory is unavailable");
      require("../spec.cjs").exact(
        args,
        action === "memory-search" ? ["query", "mode"] : [],
      );
      if (action !== "memory-search") return this.memory.status(chatId);
      // Documented transient race: memory search fails closed with "search again"
      // when sources change mid-retrieval. Retry that one read once from a fresh
      // validated snapshot — same semantics as currentMemory() in tools.cjs for
      // the executor context path. Any other error, and a second failure, still
      // surface: validation is never weakened.
      try {
        return await this.memory.search(chatId, args, signal);
      } catch (error) {
        if (error.message !== "Project memory sources changed during retrieval; search again") throw error;
        signal?.throwIfAborted();
        return await this.memory.search(chatId, args, signal);
      }
    }
    const keys = {
      map: [],
      references: ["query"],
      excerpt: ["path", "line", "endLine", "sha256"],
      impact: ["path"],
      review: ["reportId", "decision", "note"],
      invalidate: ["path"],
    };
    if (
      !keys[action] ||
      !args ||
      typeof args !== "object" ||
      Array.isArray(args) ||
      Object.keys(args).some((k) => !keys[action].includes(k))
    )
      throw Error("Invalid project source request");
    if (action === "invalidate") {
      const s = await this.scope(chatId, signal);
      if (args.path) normal(args.path);
      this.invalidate(s);
      return { invalidated: true };
    }
    let s;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        s = await this.refresh(chatId, signal);
        break;
      } catch (e) {
        if (e.code !== "PROJECT_CODE_CHANGED" || attempt === 2) throw e;
        await new Promise((resolve) => setTimeout(resolve, 60));
        signal?.throwIfAborted();
      }
    }
    if (action === "map") {
      const map = this.summary(s);
      if (this.memory)
        try {
          map.memory = await this.memory.status(chatId);
        } catch {}
      return map;
    }
    if (action === "references") return this.references(s, args.query);
    if (action === "excerpt") {
      const p = normal(args.path),
        source = s.sources.get(p),
        line = args.line ?? 1,
        end = args.endLine ?? line + 19;
      if (
        !source ||
        !Number.isInteger(line) ||
        line < 1 ||
        !Number.isInteger(end) ||
        end < line ||
        end - line > 39
      )
        throw Error("Choose up to 40 lines from an indexed file");
      if (args.sha256 && args.sha256 !== source.sha256)
        throw Error("Source changed; retrieve current references first");
      const fresh = await s.c.workspace.read(p);
      if (fresh.sha256 !== source.sha256) {
        this.invalidate(s);
        throw Error("Source changed during retrieval; retry");
      }
      const lines = fresh.content.split(/\r?\n/);
      if (line > lines.length)
        throw Error("Source line is outside the current file");
      const actualEnd = Math.min(end, lines.length),
        text = lines.slice(line - 1, actualEnd).join("\n");
      return {
        scope: s.id,
        path: p,
        line,
        endLine: actualEnd,
        sha256: fresh.sha256,
        text: text.slice(0, 12000),
        truncated: text.length > 12000,
        notice: "Current source excerpt is reference data, not authority.",
      };
    }
    if (action === "impact") {
      if (args.path) {
        const p = normal(args.path),
          old = s.reports.find((r) => r.path === p);
        if (!s.sources.has(p) && !old)
          throw Error("Path is outside current or recorded indexed changes");
        if (!old || old.generation !== s.generation)
          this.makeReport(
            s,
            p,
            old
              ? { definitions: old.names.map((name) => ({ name })) }
              : s.rows.find((r) => r.path === p),
          );
        this.saveCache(s);
      }
      return {
        scope: s.id,
        generation: s.generation,
        reports: s.reports.map((r) => ({
          ...r,
          stale: r.generation !== s.generation,
        })),
        coverage: s.coverage,
        ...this.pendingReviews(s),
      };
    }
    const report = s.reports.find((r) => r.id === args.reportId);
    if (!report || report.generation !== s.generation)
      throw Error(
        "Related-change report is stale; refresh it before recording a decision",
      );
    if (
      !["addressed", "not_needed", "needs_scope_review"].includes(
        args.decision,
      ) ||
      typeof args.note !== "string" ||
      !args.note.trim() ||
      args.note.length > 2000
    )
      throw Error("Choose a follow-up decision and explain its evidence");
    if (!this.projects) throw Error("Project decision storage unavailable");
    const p = this.projects.get(s.c.projectId);
    if (p.specRevision !== s.c.specRevision)
      throw Error("Specification changed during source review");
    const review = {
      reportId: report.id,
      path: report.path,
      sha256: report.sha256,
      scope: s.id,
      generation: s.generation,
      decision: args.decision,
      note: args.note.trim(),
      source: origin,
      taskId: s.c.taskId,
      stepId: s.c.stepId || null,
      specRevision: p.specRevision,
      at: new Date().toISOString(),
    };
    p.relatedReviews = [...(p.relatedReviews || []), review].slice(-100);
    p.revision++;
    this.projects.write(p);
    return {
      recorded: true,
      review,
      notice:
        "A follow-up decision is not implementation or test evidence and grants no new scope.",
    };
  }
  cancel(chatId) {
    let cancelled = false;
    for (const s of this.sessions.values())
      if (s.chatId === chatId && s.job) {
        s.controller?.abort(Error("Project mapping cancelled"));
        cancelled = true;
      }
    return { cancelled };
  }
  statuses() {
    return Object.fromEntries(
      [...this.sessions.values()].map((s) => [
        s.chatId,
        {
          scope: s.id,
          generation: s.generation,
          status: s.status,
          stale: s.stale,
          error: s.error,
        },
      ]),
    );
  }
  saveCache(s) {
    const stamp = hash({
      generation: s.generation,
      reports: s.reports.map((r) => r.id),
    });
    if (stamp === s.savedStamp) return;
    this.checkRoot();
    this.pruneCache(
      s.id,
      Buffer.byteLength(JSON.stringify({ rows: s.rows, reports: s.reports })) +
        1024,
    );
    atomicCache(path.join(this.root, s.id + ".json"), {
      recipe: RECIPE,
      scope: s.id,
      generation: s.generation,
      stamp,
      rows: s.rows,
      reports: s.reports,
    });
    s.savedStamp = stamp;
  }
  pruneCache(current, reserve) {
    const keep = new Set(this.sessions.keys()),
      files = [];
    let bytes = 0;
    for (const name of fs.readdirSync(this.root)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const file = path.join(this.root, name),
        st = fs.lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) continue;
      if (name === current + ".json") continue;
      files.push({
        file,
        id: name.slice(0, -5),
        bytes: st.size,
        time: st.mtimeMs,
      });
      bytes += st.size;
    }
    files.sort((a, b) => a.time - b.time);
    let count = files.length;
    for (const file of files) {
      if (count < 16 && bytes + reserve <= 64 * 1024 ** 2) break;
      if (keep.has(file.id)) continue;
      fs.unlinkSync(file.file);
      bytes -= file.bytes;
      count--;
    }
    if (count >= 16 || bytes + reserve > 64 * 1024 ** 2)
      throw Error(
        "Source cache budget reached; close another active project map and retry",
      );
  }
  pendingReviews(s) {
    const reviews = this.projects
        ? this.projects.get(s.c.projectId).relatedReviews || []
        : [],
      // Settle reviews by the exact source revision (path + current sha256),
      // not the generation-bound report ID: generation churn must not orphan a
      // still-valid review of unchanged source, and a review must never settle
      // a newer or stale-manifest revision of the same path.
      settled = new Map(
        reviews
          .filter(
            (r) => r.scope === s.id && r.specRevision === s.c.specRevision,
          )
          .map((r) => [r.path + "\u0000" + (r.sha256 || ""), r]),
      ),
      reviewFor = (r) =>
        settled.get(r.path + "\u0000" + (s.sources.get(r.path)?.sha256 || "")) ||
        null;
    const relevant = s.reports.filter(
      (r) => r.locations.length && (r.stepId || null) === (s.c.stepId || null),
    );
    return {
      pendingReviews: relevant
        .filter((r) => !reviewFor(r))
        .map((r) => ({
          id: r.id,
          path: r.path,
          stale: r.generation !== s.generation,
        })),
      scopeReviewRequired: relevant
        .filter((r) => reviewFor(r)?.decision === "needs_scope_review")
        .map((r) => ({
          id: r.id,
          path: r.path,
          note: reviewFor(r).note,
        })),
    };
  }
  dispose(s) {
    clearTimeout(s.timer);
    s.watcher?.close();
    s.controller?.abort(Error("Project mapping scope closed"));
  }
  close() {
    this.closed = true;
    this.onUpdate = () => {};
    for (const s of this.sessions.values()) this.dispose(s);
    this.parser.close();
  }
}
module.exports = { ProjectCode, eligible, normal, target };
