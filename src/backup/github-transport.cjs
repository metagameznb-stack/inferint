"use strict";
// Append-only snapshots in a fixed namespace. This does not expand the general
// repository client's write permissions to source files, workflows or deletions.
const crypto = require("node:crypto");
const { ID, MAX_BYTES, decode } = require("./profile.cjs");
const PREFIX = "inferint-backups/v1/snapshots";
const SHA = /^[a-f0-9]{40}$/;
const blobHash = (bytes) =>
  crypto
    .createHash("sha1")
    .update(Buffer.from("blob " + bytes.length + "\0"))
    .update(bytes)
    .digest("hex");
class GitHubTransport {
  constructor(github) {
    this.github = github;
  }
  async context(destination) {
    const github = this.github,
      epoch = github.epoch,
      account = github.status().account?.login;
    if (!destination || destination.account !== account)
      throw Error("Reconnect the backup repository's GitHub account");
    const check = () => {
      if (epoch !== github.epoch || account !== github.status().account?.login)
        throw Error("GitHub connection changed. Review again.");
    };
    const verify = async () => {
      check();
      const repo = await github.privateRepository(destination.fullName);
      check();
      if (repo.id !== destination.id)
        throw Error("Backup repository identity changed");
    };
    await verify();
    const token = await github.auth();
    check();
    return { root: "/repos/" + destination.fullName, token, check, verify };
  }
  async request(context, suffix, { content, missing = false } = {}) {
    const file = new RegExp(
      "^/contents/" + PREFIX + "/(" + ID.source.slice(1, -1) + ")\\.json$",
    );
    if (
      !(
        (content === undefined &&
          (suffix === "/contents/" + PREFIX ||
            /^\/git\/blobs\/[a-f0-9]{40}$/.test(suffix))) ||
        file.test(suffix)
      )
    )
      throw Error("Unsupported backup operation");
    if (
      content !== undefined &&
      (!file.test(suffix) ||
        !Buffer.isBuffer(content) ||
        content.length > MAX_BYTES)
    )
      throw Error("Invalid backup upload");
    context.check();
    // Metadata is rechecked immediately before every data operation. A repository
    // owner can still change visibility concurrently; this is a last-checked fact.
    await context.verify();
    let response;
    try {
      response = await this.github.fetcher(
        "https://api.github.com" + context.root + suffix,
        {
          method: content === undefined ? "GET" : "PUT",
          headers: {
            Authorization: "Bearer " + context.token,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2026-03-10",
            "User-Agent": "Inferint-local-harness",
            ...(content ? { "Content-Type": "application/json" } : {}),
          },
          ...(content
            ? {
                body: JSON.stringify({
                  message: "Inferint setup backup " + decode(content).id,
                  content: content.toString("base64"),
                }),
              }
            : {}),
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        },
      );
    } catch {
      throw Error(
        "GitHub backup request could not be confirmed. Verify the pending upload before retrying.",
      );
    }
    context.check();
    if (missing && response.status === 404) return null;
    if (!response.ok)
      throw Error(
        "GitHub backup request failed (HTTP " +
          response.status +
          "). Check sign-in and repository contents access.",
      );
    const chunks = [];
    let length = 0;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > 2 * 1024 ** 2)
            throw Error("GitHub backup response exceeds limits");
          chunks.push(Buffer.from(value));
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    } else {
      const bytes = Buffer.from(await response.text());
      if (bytes.length > 2 * 1024 ** 2)
        throw Error("GitHub backup response exceeds limits");
      chunks.push(bytes);
    }
    context.check();
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw Error("Invalid GitHub backup response");
    }
  }
  entry(value) {
    const id =
      typeof value?.name === "string" && value.name.endsWith(".json")
        ? value.name.slice(0, -5)
        : "";
    if (
      !ID.test(id) ||
      value.path !== PREFIX + "/" + id + ".json" ||
      value.type !== "file" ||
      !SHA.test(value.sha) ||
      !Number.isSafeInteger(value.size) ||
      value.size < 1 ||
      value.size > MAX_BYTES
    )
      throw Error("Unexpected file in the backup snapshot folder");
    return { id, blobSha: value.sha, bytes: value.size };
  }
  async list(destination) {
    const context = await this.context(destination),
      values = await this.request(context, "/contents/" + PREFIX, {
        missing: true,
      });
    if (values === null) return [];
    if (!Array.isArray(values) || values.length > 200)
      throw Error(
        "This backup repository exceeds the 200-snapshot limit. Select another private repository.",
      );
    const result = values.map((v) => this.entry(v));
    if (new Set(result.map((v) => v.id)).size !== result.length)
      throw Error("Duplicate backup snapshot identities");
    return result.sort((a, b) => b.id.localeCompare(a.id));
  }
  async readBlob(context, entry) {
    if (!ID.test(entry.id) || !SHA.test(entry.blobSha))
      throw Error("Invalid backup selection");
    const blob = await this.request(context, "/git/blobs/" + entry.blobSha);
    if (
      blob.sha !== entry.blobSha ||
      blob.encoding !== "base64" ||
      typeof blob.content !== "string" ||
      !Number.isSafeInteger(blob.size) ||
      blob.size > MAX_BYTES ||
      blob.size < 1
    )
      throw Error("Invalid GitHub backup blob");
    const base64 = blob.content.replace(/\n/g, "");
    if (
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        base64,
      )
    )
      throw Error("Invalid backup encoding");
    const bytes = Buffer.from(base64, "base64");
    if (
      bytes.length !== blob.size ||
      bytes.toString("base64") !== base64 ||
      blobHash(bytes) !== entry.blobSha
    )
      throw Error("GitHub backup blob checksum mismatch");
    const snapshot = decode(bytes);
    if (snapshot.id !== entry.id)
      throw Error("Backup snapshot identity mismatch");
    await context.verify();
    return { bytes, snapshot, blobSha: entry.blobSha };
  }
  async read(destination, entry) {
    // A supplied hash must belong to a freshly listed snapshot in this repository.
    const listed = await this.list(destination);
    const selected = listed.find(
      (e) => e.id === entry.id && e.blobSha === entry.blobSha,
    );
    if (!selected) throw Error("Backup selection changed. Refresh the list.");
    return this.readBlob(await this.context(destination), selected);
  }
  async find(destination, id) {
    if (!ID.test(id)) throw Error("Invalid snapshot identity");
    const context = await this.context(destination);
    const value = await this.request(
      context,
      "/contents/" + PREFIX + "/" + id + ".json",
      { missing: true },
    );
    if (!value)
      throw Error(
        "Upload is still unverified: snapshot was not found. No upload was retried.",
      );
    return this.readBlob(context, this.entry(value));
  }
  async upload(destination, bytes) {
    const snapshot = decode(bytes),
      list = await this.list(destination);
    if (list.length >= 200)
      throw Error(
        "The 200-snapshot limit has been reached. Select another private repository.",
      );
    if (list.some((e) => e.id === snapshot.id))
      throw Error("Snapshot already exists. It will not be overwritten.");
    const context = await this.context(destination);
    await this.request(
      context,
      "/contents/" + PREFIX + "/" + snapshot.id + ".json",
      { content: bytes },
    );
    return this.find(destination, snapshot.id);
  }
}
module.exports = { GitHubTransport, PREFIX, blobHash };
