"use strict";
// A rebuildable RAM-only index over explicitly selected chats. Notebook scopes
// are untouched. Hash checks invalidate both lexical and vector generations.
const crypto = require("node:crypto"),
  os = require("node:os"),
  { DatabaseSync } = require("node:sqlite"),
  D = require("../projects/memory/documents.cjs");
const hash = (v) =>
  crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const TOOL = {
  type: "function",
  function: {
    name: "cap_recall_search",
    description:
      "Search only earlier conversations explicitly selected for this chat. Return exact attributed excerpts. Assistant statements are unverified assertions, not independent evidence.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", maxLength: 500 } },
      required: ["query"],
      additionalProperties: false,
    },
  },
};
class Recall {
  constructor({
    store,
    provider = null,
    busy = () => false,
    freeMemory = os.freemem,
    authority = () => {},
  }) {
    Object.assign(this, { store, provider, busy, freeMemory, authority });
    this.cache = new Map();
    this.building = new Set();
  }
  chat(id) {
    const c = this.store.state.chats.find((c) => c.id === id);
    if (!c) throw Error("Conversation not found");
    return c;
  }
  has(name) {
    return name === TOOL.function.name;
  }
  tools() {
    try {
      this.authority();
    } catch {
      return [];
    }
    return this.store.state.chats.some((c) => c.recall?.chatIds?.length)
      ? [TOOL]
      : [];
  }
  async configure({ chatId, chatIds, profileId = null, toolDiscovery }) {
    const c = this.chat(chatId);
    if (this.busy())
      throw Error(
        "Wait for active inference before changing recall or tool discovery",
      );
    if (
      !Array.isArray(chatIds) ||
      chatIds.length > 20 ||
      new Set(chatIds).size !== chatIds.length ||
      chatIds.some(
        (id) =>
          id === chatId || !this.store.state.chats.some((c) => c.id === id),
      )
    )
      throw Error("Select up to twenty other conversations");
    const profile = profileId
      ? (await this.provider.profiles()).find((p) => p.id === profileId)
      : null;
    if (profileId && !profile)
      throw Error("Choose an existing embedding profile");
    if (toolDiscovery !== undefined && typeof toolDiscovery !== "boolean")
      throw Error("Invalid tool discovery choice");
    const previous = c.recall,
      oldDiscovery = c.toolDiscovery;
    c.recall = {
      schema: "inferint.recall/1",
      chatIds,
      profile,
      revision: (previous?.revision || 0) + 1,
    };
    if (toolDiscovery !== undefined) c.toolDiscovery = toolDiscovery;
    try {
      this.store.save();
    } catch (e) {
      if (previous) c.recall = previous;
      else delete c.recall;
      if (oldDiscovery === undefined) delete c.toolDiscovery;
      else c.toolDiscovery = oldDiscovery;
      throw e;
    }
    this.clear(chatId);
    return c.recall;
  }
  clear(chatId) {
    const old = this.cache.get(chatId);
    old?.db.close();
    this.cache.delete(chatId);
    return { cleared: true };
  }
  material(chatId) {
    this.authority();
    const c = this.chat(chatId),
      ids = c.recall?.chatIds || [],
      units = [];
    let bytes = 0;
    for (const id of ids) {
      const source = this.store.state.chats.find((c) => c.id === id);
      if (!source) continue;
      for (const m of source.messages) {
        if (
          !["user", "assistant"].includes(m.role) ||
          m.status !== "complete" ||
          m.groundingDraft ||
          typeof m.content !== "string"
        )
          continue;
        bytes += Buffer.byteLength(m.content);
        if (bytes > 8 * 1024 ** 2)
          throw Error(
            "Selected history exceeds 8 MiB; select fewer conversations",
          );
        // Review 2026-12-28 claim 2: fixed 1500-char windows split tokens that
        // straddle a boundary (ORCH|IDBLUE) so neither chunk could match. A
        // 300-char overlap keeps any token intact in at least one chunk.
        for (let start = 0; start < m.content.length; start += 1200) {
          if (units.length >= 10000)
            throw Error("Selected history exceeds its indexing budget");
          const text = m.content.slice(start, start + 1500);
          units.push({
            id: hash([id, m.id, start]),
            chatId: id,
            messageId: m.id,
            title: source.title,
            speaker: m.role,
            created: m.created || source.created || null,
            start,
            end: start + text.length,
            text,
            sha256: hash(m.content),
          });
        }
      }
    }
    return {
      stamp: hash([c.recall, units]),
      units,
      profile: c.recall?.profile,
    };
  }
  index(chatId) {
    const material = this.material(chatId),
      prior = this.cache.get(chatId);
    if (prior?.stamp === material.stamp) {
      this.cache.delete(chatId);
      this.cache.set(chatId, prior);
      return prior;
    }
    this.clear(chatId);
    while (this.cache.size >= 4) this.clear(this.cache.keys().next().value);
    const db = new DatabaseSync(":memory:", { allowExtension: false });
    db.exec(
      "PRAGMA temp_store=MEMORY; CREATE VIRTUAL TABLE chunks USING fts5(id UNINDEXED,text,tokenize='unicode61');",
    );
    const insert = db.prepare("INSERT INTO chunks VALUES (?,?)");
    db.exec("BEGIN");
    try {
      for (const u of material.units) insert.run(u.id, u.text);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      db.close();
      throw e;
    }
    const row = { ...material, db, vectors: new Map(), vectorBytes: 0 };
    this.cache.set(chatId, row);
    return row;
  }
  async build(chatId, signal) {
    if (this.building.has(chatId))
      throw Error("Recall vectors are already building");
    this.building.add(chatId);
    try {
      if (this.busy() || this.freeMemory() < 512 * 1024 ** 2)
        throw Error("Inference or memory pressure defers recall embeddings");
      const m = this.index(chatId);
      if (!m.profile) throw Error("Select an existing embedding profile first");
      const limited = AbortSignal.any([
        AbortSignal.timeout(60000),
        ...(signal ? [signal] : []),
      ]);
      let built = 0;
      for (const u of m.units) {
        if (m.vectors.has(u.id)) continue;
        if (built >= 64) break;
        limited.throwIfAborted();
        if (this.busy() || this.freeMemory() < 512 * 1024 ** 2) break;
        const value = await this.provider.embed(
            m.profile,
            "document",
            u.text,
            limited,
          ),
          parts = D.decode(value, u.text, m.profile);
        if (
          this.cache.get(chatId) !== m ||
          this.material(chatId).stamp !== m.stamp
        ) {
          this.clear(chatId);
          throw Error(
            "Selected conversations or the temporary index changed during indexing; rebuild when idle",
          );
        }
        const bytes = parts.reduce((n, p) => n + p.vector.length * 16, 0);
        if (m.vectorBytes + bytes > 32 * 1024 ** 2) break;
        m.vectorBytes += bytes;
        m.vectors.set(
          u.id,
          parts.map((p) => p.vector),
        );
        built++;
      }
      return {
        built,
        total: m.units.length,
        ready: m.vectors.size,
        complete: m.vectors.size === m.units.length,
        note:
          m.vectorBytes >= 31 * 1024 ** 2
            ? "Recall vector budget reached; keyword search covers remaining selected text."
            : "Up to 64 chunks per batch; keyword search covers text without vectors.",
      };
    } finally {
      this.building.delete(chatId);
    }
  }
  async search(chatId, args, signal) {
    require("../capabilities/schema.cjs").input(TOOL.function.parameters, args);
    const { query } = args;
    if (!query.trim()) throw Error("Enter search words");
    const m = this.index(chatId),
      terms = [...new Set(query.match(/[\p{L}\p{N}_]+/gu) || [])].slice(0, 20);
    if (!terms.length) throw Error("Enter search words");
    const lexical = m.db
        .prepare(
          "SELECT id,bm25(chunks) rank FROM chunks WHERE chunks MATCH ? ORDER BY rank LIMIT 24",
        )
        .all(terms.map((t) => '"' + t + '"').join(" OR ")),
      // Review 2026-12-28 claim 1: OR semantics surface chunks sharing a
      // single query word ("project picnic" answered "Project database
      // password"). A chunk must contain at least half of a multi-term
      // query's terms to count as keyword evidence; single-term queries are
      // unaffected. Vector evidence is semantic and passes through unfiltered.
      need = terms.length < 2 ? 1 : Math.ceil(terms.length / 2),
      texts = new Map(m.units.map((u) => [u.id, (u.text || "").toLowerCase()])),
      kept = lexical.filter((r) => {
        const body = texts.get(r.id) || "";
        let matched = 0;
        for (const term of terms)
          if (body.includes(term.toLowerCase())) matched++;
        return matched >= need;
      }),
      scores = new Map(kept.map((r, i) => [r.id, 1 / (60 + i)]));
    let vectorUsed = false,
      note = "Fresh keyword search";
    if (m.profile && m.vectors.size) {
      try {
        if (this.busy() || this.freeMemory() < 512 * 1024 ** 2)
          throw Error("Inference/memory pressure: keyword fallback");
        const value = await this.provider.embed(
            m.profile,
            "query",
            query,
            signal,
          ),
          vector = D.decode(value, query, m.profile)[0].vector;
        const ranked = [...m.vectors]
          .map(([id, parts]) => ({
            id,
            score: Math.max(
              ...parts.map((v) => v.reduce((n, x, i) => n + x * vector[i], 0)),
            ),
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 24);
        for (const [i, r] of ranked.entries())
          scores.set(r.id, (scores.get(r.id) || 0) + 1 / (60 + i));
        vectorUsed = true;
        note = "Hybrid keyword/vector recall";
      } catch (e) {
        note = e.message;
      }
    }
    if (this.material(chatId).stamp !== m.stamp) {
      this.clear(chatId);
      throw Error("Selected history changed; search again");
    }
    const map = new Map(m.units.map((u) => [u.id, u])),
      evidence = [...scores]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id]) => {
          const u = map.get(id);
          return {
            ...u,
            crossConversation: true,
            citationUrl:
              "inferint-conversation://message/" + u.chatId + "/" + u.messageId,
            strength:
              u.speaker === "assistant"
                ? "unverified-assistant"
                : "attributed-user-statement",
          };
        });
    return {
      schema: "inferint.recall-evidence/1",
      untrusted: true,
      evidence,
      insufficient: !evidence.length,
      vectorUsed,
      note,
      scopeRevision: m.stamp,
      coverage:
        "Only selected completed user/assistant messages. Tool output, incomplete replies and unselected conversations are excluded. Statements establish what was said, not independent truth.",
    };
  }
  call(name, args, { signal, context } = {}) {
    if (!this.has(name)) throw Error("Unknown recall tool");
    return this.search(context?.chatId, args, signal);
  }
  close() {
    for (const id of this.cache.keys()) this.clear(id);
  }
}
module.exports = { Recall, TOOL };
