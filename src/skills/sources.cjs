"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  yaml = require("js-yaml");
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
function snapshot(url, files, kind, coverage) {
  return {
    schema: "inferint.skill-source/1",
    repository: url,
    kind,
    commit: hash(JSON.stringify(files)),
    files: files.map((f) => ({ ...f, sha256: hash(f.content) })),
    coverage,
  };
}
function local(directory) {
  if (fs.lstatSync(directory).isSymbolicLink())
    throw Error("Choose a real skill folder, not a link");
  const root = fs.realpathSync(directory),
    files = [];
  let bytes = 0;
  function walk(at, depth) {
    if (depth > 6) throw Error("Skill folder is too deep");
    if (fs.lstatSync(at).isSymbolicLink())
      throw Error("Skill folders cannot contain links");
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      if (
        entry.name.startsWith(".") ||
        ["node_modules", "vendor", ".git"].includes(entry.name)
      )
        continue;
      const target = path.join(at, entry.name),
        stat = fs.lstatSync(target);
      if (stat.isSymbolicLink() || (stat.nlink > 1 && !stat.isDirectory()))
        throw Error("Linked or shared files cannot be imported");
      if (stat.isDirectory()) {
        walk(target, depth + 1);
        continue;
      }
      if (!stat.isFile() || stat.size > 65536)
        throw Error(
          "Each skill source must be a regular text file under 64 KiB",
        );
      const data = fs.readFileSync(target);
      if (data.includes(0))
        throw Error("Executable and binary assets are not imported");
      bytes += data.length;
      if (files.length >= 64 || bytes > 512 * 1024)
        throw Error("Skill folder exceeds its inspection budget");
      files.push({
        path: path.relative(root, target).replaceAll("\\", "/"),
        content: data.toString("utf8"),
      });
    }
  }
  walk(root, 0);
  if (!files.some((f) => f.path === "SKILL.md"))
    throw Error("Choose a folder containing SKILL.md");
  return snapshot(
    "local-skill:" + path.basename(root),
    files,
    "local",
    "Selected local text, including scripts for inspection only. Files are stored as JSON data; no scripts are installed or run.",
  );
}
function parseSkill(source) {
  const file = source.files.find((f) => f.path === "SKILL.md");
  if (!file) throw Error("SKILL.md is missing");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(file.content);
  if (!match || match[1].length > 16384 || /(?:^|\s)[&*!][\w-]/m.test(match[1]))
    throw Error("Use simple YAML skill metadata without tags or aliases");
  const meta = yaml.load(match[1], { schema: yaml.JSON_SCHEMA });
  if (
    !meta ||
    typeof meta.name !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(meta.name) ||
    meta.name.length > 64 ||
    typeof meta.description !== "string" ||
    !meta.description.trim() ||
    meta.description.length > 1000
  )
    throw Error("Skill needs a simple name and description");
  return {
    schema: "inferint.capability/2",
    kind: "skill",
    name: meta.name,
    description: meta.description,
    instructions: match[2].trim(),
  };
}
async function remote(
  url,
  {
    signal,
    inspect,
    request = require("../web/network.cjs").request,
    get,
    onProgress,
    skillPath,
    assertCurrent,
  } = {},
) {
  const u = require("../web/network.cjs").address(url);
  if (
    [...u.searchParams.keys()].some((k) =>
      /(?:token|secret|password|api[-_]?key|signature|credential)/i.test(k),
    )
  )
    throw Error("Use a public source URL without credentials");
  if (["github.com", "raw.githubusercontent.com"].includes(u.hostname)) {
    const source = await (
      inspect || require("./repository-source.cjs").inspect
    )(u.href, {
      signal,
      skillFiles: true,
      get,
      onProgress,
      skillPath,
      assertCurrent,
    });
    return { ...source, kind: "repository" };
  }
  assertCurrent?.();
  const response = await request(u.href, {
    signal,
    maxBytes: 512 * 1024,
    timeout: 20000,
    redirects: 3,
  });
  signal?.throwIfAborted();
  assertCurrent?.();
  if (response.status !== 200)
    throw Error(
      "Source is not publicly readable; supply an approved local export",
    );
  const type = response.headers["content-type"] || "";
  if (!/text\/|application\/(?:json|xhtml)/i.test(type))
    throw Error("Use a readable repository page or article");
  if (
    /\/SKILL\.md$/i.test(new URL(response.url).pathname) &&
    /text\/(?:plain|markdown)/i.test(type)
  )
    return snapshot(
      response.url,
      [
        {
          path: "SKILL.md",
          content: new TextDecoder("utf-8", { fatal: true }).decode(
            response.bytes,
          ),
        },
      ],
      "url",
      "One public SKILL.md source; linked repository traversal requires a GitHub source URL.",
    );
  const page = require("../web/extract.cjs").extract({
    html: response.bytes.toString("utf8"),
    url: response.url,
    contentType: type,
    status: response.status,
    headers: response.headers,
  });
  if (page.status !== "ok" || !page.text)
    throw Error("Source is blocked or empty; supply readable text instead");
  if (page.text.length > 120000)
    throw Error(
      "Page exceeds the source text budget; use a shorter source or a reviewed local export",
    );
  return snapshot(
    response.url,
    [{ path: "article.txt", content: page.text }],
    "article",
    "Readable page text only, not a complete repository. Private/login/challenge pages require a local export.",
  );
}
module.exports = { snapshot, local, remote, parseSkill };
