"use strict";
// Public, commit-pinned GitHub traversal. Repository blobs remain inspection data.
const crypto = require("node:crypto"),
  path = require("node:path").posix;
const LIMITS = Object.freeze({
  directories: 64,
  entries: 4000,
  depth: 12,
  files: 48,
  fileBytes: 65536,
  bytes: 384 * 1024,
  links: 512,
  requests: 56,
});
const sha256 = (bytes) =>
  crypto.createHash("sha256").update(bytes).digest("hex");
const ignored = new Set([
  "node_modules",
  "vendor",
  "dist",
  "build",
  "target",
  "coverage",
  "__pycache__",
]);
function safePath(value) {
  return (
    typeof value === "string" &&
    value.length <= 512 &&
    value
      .split("/")
      .every(
        (s) =>
          s &&
          s !== "." &&
          s !== ".." &&
          !s.startsWith(".") &&
          !/[\\\x00-\x1f]/.test(s),
      )
  );
}
function allowedPath(value) {
  return (
    safePath(value) &&
    !value
      .split("/")
      .some(
        (s) =>
          ignored.has(s.toLowerCase()) ||
          /(?:secret|credential|private[-_.]?key|\.pem$)/i.test(s),
      )
  );
}
function eligible(value) {
  return (
    allowedPath(value) &&
    /(?:^|\/)(?:[^/]+\.(?:md|mdx|rst|txt|json|ya?ml)|LICENSE(?:\.[^/]+)?)$/i.test(
      value,
    ) &&
    !/(?:lock|package-lock)\.(?:json|ya?ml)$/i.test(value)
  );
}
function parse(value) {
  const u = require("../web/network.cjs").address(value);
  if (!["github.com", "raw.githubusercontent.com"].includes(u.hostname))
    return null;
  if (u.search || u.hash)
    throw Error("Use a public repository URL without query parameters");
  let parts;
  try {
    parts = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    throw Error("Invalid repository path encoding");
  }
  const [owner, name, ...tail] = parts;
  if (
    ![owner, name].every(
      (s) =>
        typeof s === "string" &&
        /^[A-Za-z0-9_.-]{1,100}$/.test(s) &&
        ![".", ".."].includes(s),
    )
  )
    throw Error("Use a public GitHub repository URL");
  const repo = owner + "/" + name.replace(/\.git$/, "");
  if (!tail.length) return { repo, tail: [], file: false };
  if (u.hostname === "raw.githubusercontent.com")
    return { repo, tail, file: true };
  const [kind, ...rest] = tail;
  if (!["tree", "blob", "raw"].includes(kind) || !rest.length)
    throw Error("Use a repository root, tree or file URL");
  return { repo, tail: rest, file: kind !== "tree" };
}
async function inspect(
  value,
  {
    signal,
    get = require("../capabilities/http.cjs").get,
    onProgress = () => {},
    skillPath,
    assertCurrent,
  } = {},
) {
  const selected = parse(value);
  if (!selected)
    throw Error("Repository traversal currently supports public GitHub URLs");
  const api = "https://api.github.com/repos/" + selected.repo;
  let requests = 0;
  const json = async (route) => {
    signal?.throwIfAborted();
    assertCurrent?.();
    if (requests >= LIMITS.requests)
      throw Error("Repository request budget reached; narrow the source URL");
    requests++;
    let raw;
    try {
      raw = await get(api + route, { signal, maxBytes: 2 * 1024 ** 2 });
    } catch (error) {
      if (/HTTP (?:403|429)\b/.test(error.message))
        throw Error(
          "GitHub refused public access or rate-limited this source. Retry later, narrow the URL, or use a local export.",
        );
      throw error;
    }
    signal?.throwIfAborted();
    assertCurrent?.();
    try {
      return JSON.parse(raw);
    } catch {
      throw Error("GitHub returned invalid repository metadata");
    }
  };
  const metadata = await json("");
  if (
    metadata.private ||
    metadata.full_name?.toLowerCase() !== selected.repo.toLowerCase() ||
    typeof metadata.default_branch !== "string"
  )
    throw Error("Choose an accessible public GitHub repository");
  let commit,
    suffix = [],
    resolvedRef = metadata.default_branch;
  if (!selected.tail.length)
    commit = await json(
      "/commits/" + encodeURIComponent(metadata.default_branch),
    );
  else if (/^[a-f0-9]{40}$/.test(selected.tail[0])) {
    resolvedRef = selected.tail[0];
    commit = await json("/commits/" + resolvedRef);
    suffix = selected.tail.slice(1);
  } else if (
    selected.tail
      .slice(0, metadata.default_branch.split("/").length)
      .join("/") === metadata.default_branch
  ) {
    commit = await json(
      "/commits/" + encodeURIComponent(metadata.default_branch),
    );
    suffix = selected.tail.slice(metadata.default_branch.split("/").length);
  } else {
    // Resolve slash-containing refs without treating an unverified URL segment
    // as a branch or following another repository. Bound failed prefix probes.
    const candidates = Array.from(
      { length: Math.min(selected.tail.length, 8) },
      (_, i) => Math.min(selected.tail.length, 8) - i,
    );
    for (const n of candidates) {
      try {
        resolvedRef = selected.tail.slice(0, n).join("/");
        commit = await json("/commits/" + encodeURIComponent(resolvedRef));
        suffix = selected.tail.slice(n);
        break;
      } catch (e) {
        if (!/HTTP 404\b/.test(e.message)) throw e;
      }
    }
  }
  if (!/^[a-f0-9]{40}$/.test(commit?.sha))
    throw Error(
      "Could not resolve the repository ref; use a commit-pinned URL",
    );
  let prefix = suffix.join("/"),
    selectedFile = selected.file ? prefix : null;
  if (selected.file)
    prefix = path.dirname(prefix) === "." ? "" : path.dirname(prefix);
  if (
    (prefix && !allowedPath(prefix)) ||
    (selectedFile && !allowedPath(selectedFile))
  )
    throw Error("Choose a supported public source path");
  if (skillPath !== undefined) {
    if (
      !allowedPath(skillPath) ||
      !/(?:^|\/)SKILL\.md$/i.test(skillPath) ||
      (prefix && !skillPath.startsWith(prefix + "/"))
    )
      throw Error("Select a SKILL.md inside the chosen repository subtree");
    selectedFile = skillPath;
    prefix = path.dirname(skillPath) === "." ? "" : path.dirname(skillPath);
  }
  const exclusions = [],
    blobs = new Map(),
    pending = [{ sha: commit.sha, at: "", depth: 0 }];
  let directories = 0,
    entries = 0,
    partial = false;
  const note = (reason) => {
    partial = true;
    if (!exclusions.includes(reason)) exclusions.push(reason);
  };
  while (pending.length) {
    signal?.throwIfAborted();
    if (requests >= LIMITS.requests - 12) {
      note(
        "Repository traversal request budget reached; remaining requests are reserved for source text.",
      );
      break;
    }
    if (directories >= LIMITS.directories || entries >= LIMITS.entries) {
      note(
        "Repository traversal limit reached; narrow the source URL to continue.",
      );
      break;
    }
    const next = pending.shift(),
      tree = await json("/git/trees/" + next.sha);
    directories++;
    if (!Array.isArray(tree.tree))
      throw Error("GitHub did not return a repository tree");
    if (tree.truncated) note("GitHub truncated a directory listing.");
    const names = new Set();
    for (const entry of tree.tree) {
      if (++entries > LIMITS.entries) {
        note("Repository entry limit reached.");
        break;
      }
      if (typeof entry.path !== "string" || entry.path.includes("/"))
        throw Error("Invalid repository tree entry");
      if (names.has(entry.path))
        throw Error("Ambiguous repository directory entry");
      names.add(entry.path);
      const name = next.at ? next.at + "/" + entry.path : entry.path;
      if (!allowedPath(name)) continue;
      const inScope =
        !prefix || name === prefix || name.startsWith(prefix + "/");
      const leadsToScope = prefix && prefix.startsWith(name + "/");
      if (entry.type === "tree" && (inScope || leadsToScope)) {
        if (!/^[a-f0-9]{40}$/.test(entry.sha))
          throw Error("Invalid repository directory identity");
        if (next.depth >= LIMITS.depth) {
          note("Repository depth limit reached.");
          continue;
        }
        pending.push({ sha: entry.sha, at: name, depth: next.depth + 1 });
      } else if (
        inScope &&
        entry.type === "blob" &&
        ["100644", "100755"].includes(entry.mode)
      ) {
        if (
          !Number.isSafeInteger(entry.size) ||
          entry.size < 0 ||
          !/^[a-f0-9]{40}$/.test(entry.sha)
        )
          throw Error("Invalid repository file identity");
        blobs.set(name, { ...entry, path: name });
      }
      // Submodules and symbolic links are never traversed.
    }
    onProgress({
      stage: "traversing",
      directories,
      entries,
      files: 0,
      bytes: 0,
    });
  }
  if (selectedFile && !blobs.has(selectedFile))
    throw Error(
      "Selected source was not found within traversal limits; use a narrower URL",
    );
  const skillPaths = [...blobs.keys()]
    .filter((name) => /(?:^|\/)SKILL\.md$/i.test(name))
    .sort();
  const priority = (name) =>
    name === selectedFile
      ? -1
      : /(?:^|\/)SKILL\.md$/i.test(name)
        ? 0
        : /(?:^|\/)readme[^/]*$/i.test(name)
          ? 1
          : 2;
  const queue = [...blobs.keys()]
    .filter(eligible)
    .sort((a, b) => priority(a) - priority(b) || a.localeCompare(b));
  if (selectedFile && !queue.includes(selectedFile))
    queue.unshift(selectedFile);
  const visited = new Set(),
    files = [],
    links = [];
  let bytes = 0;
  while (queue.length) {
    signal?.throwIfAborted();
    if (requests >= LIMITS.requests) {
      note("Repository source request budget reached; narrow the source URL.");
      break;
    }
    const name = queue.shift();
    if (visited.has(name)) continue;
    visited.add(name);
    if (files.length >= LIMITS.files) {
      note(
        "Source file limit reached; narrow the URL or review the inspected subset.",
      );
      break;
    }
    const entry = blobs.get(name);
    if (!entry) continue;
    if (entry.size > LIMITS.fileBytes || bytes + entry.size > LIMITS.bytes) {
      note("Source text size limit omitted " + name);
      continue;
    }
    const blob = await json("/git/blobs/" + entry.sha);
    if (blob.encoding !== "base64" || typeof blob.content !== "string")
      throw Error("Unsupported repository blob");
    const data = Buffer.from(blob.content, "base64");
    if (
      data.length !== entry.size ||
      crypto
        .createHash("sha1")
        .update("blob " + data.length + "\0")
        .update(data)
        .digest("hex") !== entry.sha
    )
      throw Error("Repository blob identity mismatch");
    if (data.includes(0)) {
      if (eligible(name) || name === selectedFile)
        note("Binary source omitted: " + name);
      continue;
    }
    let content;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      note("Non-UTF-8 source omitted: " + name);
      continue;
    }
    const url =
      "https://github.com/" +
      selected.repo +
      "/blob/" +
      commit.sha +
      "/" +
      name.split("/").map(encodeURIComponent).join("/");
    files.push({
      path: name,
      content,
      sha256: sha256(data),
      gitBlob: entry.sha,
      url,
    });
    bytes += data.length;
    if (/\.(?:md|mdx)$/i.test(name)) {
      const references = [
        ...content.matchAll(/\[[^\]\n]*\]\(<?([^\s)>]+)>?(?:\s+[^)]*)?\)/g),
        ...content.matchAll(/^\s*\[[^\]\n]+\]:\s*<?([^\s>]+)>?/gm),
        ...content.matchAll(/\bhref=["']([^"']+)["']/gi),
      ];
      for (const match of references) {
        if (links.length >= LIMITS.links) {
          note("Documentation link limit reached.");
          break;
        }
        let target,
          reason = "outside selected source";
        try {
          const raw = match[1].split("#")[0];
          if (!raw) continue;
          if (/^https?:/i.test(raw)) {
            const linked = parse(raw);
            if (
              linked?.repo.toLowerCase() === selected.repo.toLowerCase() &&
              linked.file
            ) {
              if (linked.tail[0] === commit.sha)
                target = linked.tail.slice(1).join("/");
              else if (
                linked.tail
                  .slice(0, resolvedRef.split("/").length)
                  .join("/") === resolvedRef
              )
                target = linked.tail
                  .slice(resolvedRef.split("/").length)
                  .join("/");
            }
          } else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && !raw.startsWith("/"))
            target = path.normalize(
              path.join(path.dirname(name), decodeURIComponent(raw)),
            );
          if (
            target &&
            allowedPath(target) &&
            (!prefix || target.startsWith(prefix + "/")) &&
            blobs.has(target)
          ) {
            if (
              !/\.(?:md|mdx|rst|txt|json|ya?ml|py|js|cjs|mjs|ts|sh|ps1)$/i.test(
                target,
              )
            )
              reason = "unsupported asset";
            else {
              if (!visited.has(target)) queue.unshift(target);
              reason = "followed";
            }
          }
        } catch {
          reason = "unsupported link";
        }
        links.push({
          from: name,
          target: target || match[1].slice(0, 512),
          result: reason,
        });
      }
    }
    onProgress({
      stage: "reading",
      directories,
      entries,
      files: files.length,
      bytes,
    });
  }
  if (!files.length)
    throw Error("No supported readable source files were found");
  const repository =
    "https://github.com/" +
    selected.repo +
    "/tree/" +
    commit.sha +
    (prefix ? "/" + prefix.split("/").map(encodeURIComponent).join("/") : "");
  return {
    schema: "inferint.skill-source/1",
    repository,
    kind: "repository",
    commit: commit.sha,
    files,
    bytes,
    coverage:
      "Traversed " +
      directories +
      " directories; inspected " +
      files.length +
      " text files (" +
      bytes +
      " bytes) at commit " +
      commit.sha +
      ". " +
      (partial
        ? "Partial coverage: " + exclusions.join(" ")
        : "Eligible documentation and linked text within the selected subtree were inspected.") +
      " Binaries, generated folders, hidden files, submodules and links outside this repository scope are excluded. Source code is never executed.",
    crawl: {
      requests,
      partial,
      directories,
      entries,
      files: files.length,
      bytes,
      prefix,
      selectedFile,
      skillPaths,
      exclusions,
      links,
      limits: LIMITS,
    },
  };
}
module.exports = { inspect, parse, eligible, allowedPath, LIMITS };
