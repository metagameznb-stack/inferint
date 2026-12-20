"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const R = require("../src/skills/repository-source.cjs");
const COMMIT = "a".repeat(40);
function github(files, { branch = "main", extra = [] } = {}) {
  const root = {},
    trees = new Map(),
    blobs = new Map(),
    requests = [];
  for (const [name, content] of Object.entries(files)) {
    const parts = name.split("/"),
      leaf = parts.pop();
    let directory = root;
    for (const part of parts) directory = directory[part] ||= {};
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content),
      sha = crypto
        .createHash("sha1")
        .update("blob " + bytes.length + "\0")
        .update(bytes)
        .digest("hex");
    directory[leaf] = { bytes, sha };
    blobs.set(sha, { encoding: "base64", content: bytes.toString("base64") });
  }
  function tree(directory) {
    const rows = Object.entries(directory).map(([name, value]) =>
      value.bytes
        ? {
            path: name,
            type: "blob",
            mode: "100644",
            sha: value.sha,
            size: value.bytes.length,
          }
        : { path: name, type: "tree", mode: "040000", sha: tree(value) },
    );
    const sha = crypto
      .createHash("sha1")
      .update(JSON.stringify(rows))
      .digest("hex");
    trees.set(sha, { tree: rows, truncated: false });
    return sha;
  }
  const rootHash = tree(root);
  trees.set(COMMIT, structuredClone(trees.get(rootHash)));
  trees.get(COMMIT).tree.push(...extra);
  const get = async (url) => {
    requests.push(url);
    const route = url.slice("https://api.github.com/repos/acme/skills".length);
    if (!route)
      return JSON.stringify({
        private: false,
        full_name: "acme/skills",
        default_branch: branch,
      });
    if (
      route === "/commits/" + encodeURIComponent(branch) ||
      route === "/commits/" + COMMIT
    )
      return JSON.stringify({ sha: COMMIT });
    if (route.startsWith("/commits/")) throw Error("Connector HTTP 404");
    const value = route.startsWith("/git/trees/")
      ? trees.get(route.slice(11))
      : route.startsWith("/git/blobs/")
        ? blobs.get(route.slice(11))
        : null;
    if (!value) throw Error("Unexpected fixture route " + route);
    return JSON.stringify(value);
  };
  return { get, trees, blobs, requests };
}

test("repository import traverses nested documentation and linked script text once at one pinned commit", async () => {
  const f = github(
    {
      "SKILL.md":
        "[Guide](references/guide.md) [Helper][helper]\n[helper]: scripts/check.py\n[Cycle](SKILL.md)\n[External](https://elsewhere.example/path)\n[Other ref](https://github.com/acme/skills/blob/other/other.md)",
      "references/guide.md":
        "[Home](../SKILL.md) [Branch link](https://github.com/acme/skills/blob/main/references/deep/checks.md)",
      "references/deep/checks.md": "Verify actual check results.",
      "scripts/check.py": "raise Exception('INSPECTION_ONLY')",
      "node_modules/ignored/SKILL.md": "Must not fetch.",
    },
    {
      extra: [
        {
          path: "linked.md",
          type: "blob",
          mode: "120000",
          size: 4,
          sha: "b".repeat(40),
        },
        {
          path: "submodule",
          type: "commit",
          mode: "160000",
          sha: "c".repeat(40),
        },
      ],
    },
  );
  const progress = [],
    source = await R.inspect("https://github.com/acme/skills", {
      get: f.get,
      onProgress: (p) => progress.push(p),
    });
  assert.equal(source.commit, COMMIT);
  assert.deepEqual(source.files.map((f) => f.path).sort(), [
    "SKILL.md",
    "references/deep/checks.md",
    "references/guide.md",
    "scripts/check.py",
  ]);
  assert(
    source.files.every(
      (f) =>
        f.url.includes("/blob/" + COMMIT + "/") &&
        /^[a-f0-9]{64}$/.test(f.sha256),
    ),
  );
  assert.equal(
    new Set(f.requests.filter((url) => url.includes("/git/blobs/"))).size,
    source.files.length,
  );
  assert(
    source.crawl.links.some(
      (l) => l.target === "scripts/check.py" && l.result === "followed",
    ),
  );
  assert(
    source.crawl.links.some((l) => l.result === "outside selected source"),
  );
  assert.equal(source.crawl.partial, false);
  assert(
    progress.some((p) => p.stage === "traversing") &&
      progress.some((p) => p.stage === "reading"),
  );
});

test("tree/file/raw URLs and slash-containing refs preserve the selected subtree", async () => {
  const files = {
    "skills/a/SKILL.md":
      "[Guide](references/guide.md) [Sibling](../b/SKILL.md)",
    "skills/a/references/guide.md": "Scope A.",
    "skills/b/SKILL.md": "Scope B.",
  };
  for (const url of [
    "https://github.com/acme/skills/tree/feature/workflow/skills/a",
    "https://github.com/acme/skills/blob/feature/workflow/skills/a/SKILL.md",
    "https://raw.githubusercontent.com/acme/skills/feature/workflow/skills/a/SKILL.md",
  ]) {
    const f = github(files, { branch: "feature/workflow" }),
      source = await R.inspect(url, { get: f.get });
    assert.equal(source.crawl.prefix, "skills/a");
    assert.deepEqual(source.crawl.skillPaths, ["skills/a/SKILL.md"]);
    assert(source.files.every((f) => f.path.startsWith("skills/a/")));
    assert.equal(
      source.crawl.links.find((l) => l.target === "skills/b/SKILL.md").result,
      "outside selected source",
    );
  }
});

test("multiple discovered skills can be narrowed to one without switching revision", async () => {
  const f = github({
    "skills/a/SKILL.md": "Skill A.",
    "skills/b/SKILL.md": "Skill B.",
  });
  const all = await R.inspect("https://github.com/acme/skills", { get: f.get });
  assert.equal(all.crawl.skillPaths.length, 2);
  const selected = await R.inspect(all.repository, {
    get: f.get,
    skillPath: "skills/b/SKILL.md",
  });
  assert.deepEqual(
    selected.files.map((f) => f.path),
    ["skills/b/SKILL.md"],
  );
  assert.equal(selected.commit, all.commit);
  await assert.rejects(
    R.inspect(selected.repository, {
      get: f.get,
      skillPath: "skills/a/SKILL.md",
    }),
    /inside the chosen/,
  );
});

test("repository limits remain visible and source files are not silently truncated", async () => {
  const files = {
    "SKILL.md": "Primary skill.",
    "references/large.md": "x".repeat(R.LIMITS.fileBytes + 1),
  };
  for (let i = 0; i < R.LIMITS.files + 2; i++)
    files["docs/part-" + i + ".md"] = "A short document.";
  const f = github(files),
    source = await R.inspect("https://github.com/acme/skills", { get: f.get });
  assert.equal(source.crawl.partial, true);
  assert(source.files.length <= R.LIMITS.files);
  assert(source.crawl.exclusions.length > 0);
  assert.match(source.coverage, /Partial coverage/);
  assert.equal(
    source.files.some((f) => f.path === "references/large.md"),
    false,
  );
});

test("directory budgets stop traversal and report incomplete coverage", async () => {
  const files = { "SKILL.md": "Top-level skill." };
  for (let i = 0; i < R.LIMITS.directories + 2; i++)
    files["dir-" + i + "/note.md"] = "Note.";
  const f = github(files),
    source = await R.inspect("https://github.com/acme/skills", { get: f.get });
  assert(source.crawl.directories <= R.LIMITS.directories);
  assert(f.requests.length <= R.LIMITS.requests);
  assert.equal(source.crawl.partial, true);
  assert(
    source.crawl.exclusions.some((s) => /traversal.*(?:limit|budget)/.test(s)),
  );
});

test("blob identity changes abort inspection", async () => {
  const f = github({ "SKILL.md": "Known source." });
  f.blobs.values().next().value.content =
    Buffer.from("Wrong source.").toString("base64");
  await assert.rejects(
    R.inspect("https://github.com/acme/skills", { get: f.get }),
    /identity mismatch/,
  );
});

test("binary and invalid UTF-8 documents are omitted with explicit partial coverage", async () => {
  const f = github({
    "SKILL.md": "Valid source.",
    "docs/binary.md": Buffer.from([0, 1, 2]),
    "docs/invalid.md": Buffer.from([0xff, 0xfe]),
  });
  const source = await R.inspect("https://github.com/acme/skills", {
    get: f.get,
  });
  assert.deepEqual(
    source.files.map((f) => f.path),
    ["SKILL.md"],
  );
  assert.equal(source.crawl.partial, true);
  assert(source.crawl.exclusions.some((s) => /Binary/.test(s)));
  assert(source.crawl.exclusions.some((s) => /UTF-8/.test(s)));
});

test("cancellation stops traversal and no external destination is requested", async () => {
  const f = github({ "SKILL.md": "Source." }),
    ctrl = new AbortController();
  await assert.rejects(
    R.inspect("https://github.com/acme/skills", {
      get: f.get,
      signal: ctrl.signal,
      onProgress: () => ctrl.abort(),
    }),
    { name: "AbortError" },
  );
  assert.equal(
    f.requests.some((url) => url.includes("/git/blobs/")),
    false,
  );
  for (const url of [
    "https://127.0.0.1/private",
    "https://user:password@github.com/acme/skills",
    "https://github.com/acme/skills/issues/1",
    "https://github.com/acme/skills/tree/main/../private",
    "https://github.com/acme/skills?token=secret",
  ]) {
    await assert.rejects(R.inspect(url, { get: f.get }));
  }
  assert(
    f.requests.every((url) =>
      url.startsWith("https://api.github.com/repos/acme/skills"),
    ),
  );
});

test("source permission revocation stops subsequent repository requests", async () => {
  const f = github({ "SKILL.md": "Source." });
  let allowed = true;
  await assert.rejects(
    R.inspect("https://github.com/acme/skills", {
      get: f.get,
      onProgress: () => {
        allowed = false;
      },
      assertCurrent: () => {
        if (!allowed) throw Error("Source permission revoked");
      },
    }),
    /permission revoked/,
  );
  assert.equal(
    f.requests.some((url) => url.includes("/git/blobs/")),
    false,
  );
});
