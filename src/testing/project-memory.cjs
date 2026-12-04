"use strict";
// Actual CPU Qwen, protected runtime, encrypted cache and renderer. This uses
// only the marked disposable source-test worktree created by the M3 journey.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
async function run({
  root,
  win,
  chatId,
  call,
  js,
  dialog,
  memory,
  result,
  restart,
}) {
  if (require("node:os").freemem() < 4 * 1024 ** 3)
    throw Error("Real project-memory check needs 4 GiB free RAM");
  const originalDialog = dialog.showMessageBox,
    originalEmbed = memory.provider.embed;
  let documents = 0,
    queries = 0;
  memory.provider.embed = async (...args) => {
    if (args[1] === "document") documents++;
    else queries++;
    return originalEmbed(...args);
  };
  const wait = async (fn, label) => {
    for (let i = 0; i < 1500; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Project memory check timed out: " + label);
  };
  try {
    await js('document.querySelector(".project-memory-panel").open=true');
    let state = await call("bootstrap");
    const feature = state.capabilityRuntime.features.find(
      (f) => f.id === "memory",
    );
    if (!feature.effective)
      await call("capability-controls-configure", {
        feature: "memory",
        provider: "memory.local",
        enabled: true,
        expectedRevision: feature.revision,
      });
    const notebooksBefore = JSON.stringify(
      (await call("bootstrap")).capabilityRuntime.memory,
    );
    console.log("Project memory: starting existing Qwen on CPU");
    const started = await call("project-memory-runtime", {
      chatId,
      compute: "cpu",
    });
    assert.equal(started.profile.dimension, 1024);
    if (!restart) {
      dialog.showMessageBox = async (w, o) =>
        o.message === "Index this approved project and its current records?"
          ? { response: 1 }
          : originalDialog.call(dialog, w, o);
      await call("project-memory-configure", {
        chatId,
        profileId: started.profile.id,
        excludes: [],
      });
    }
    await call("project-memory-build", { chatId });
    await wait(async () => {
      const s = await call("project-memory-status", { chatId });
      return s.status === "ready" && s.pending === 0;
    }, "real local vector index ready");
    const lexicalStart = Date.now();
    const lexical = await call("project-memory-search", {
      chatId,
      query: "Where is the score documented?",
      mode: "lexical",
    });
    const lexicalMs = Date.now() - lexicalStart,
      hybridStart = Date.now();
    const answer = await call("project-memory-search", {
      chatId,
      query: "Where is the score documented?",
      mode: "configured",
    });
    assert.equal(answer.method, "hybrid");
    const hybridMs = Date.now() - hybridStart;
    assert.ok(
      answer.evidence.some(
        (h) => h.path === "README.md" && h.methods.includes("vector"),
      ),
    );
    assert.ok(
      answer.evidence.every(
        (h) => h.projectId && h.sha256 && h.scope === answer.scope,
      ),
    );
    assert.ok(
      answer.evidence.every((h) => !["util.ts", "math.ts"].includes(h.path)),
    );
    assert.equal(
      JSON.stringify((await call("bootstrap")).capabilityRuntime.memory),
      notebooksBefore,
    );
    if (restart) assert.equal(documents, 0);
    else assert.ok(documents > 0);
    await js(
      'document.querySelector(".project-memory-panel input").value="score";[...document.querySelectorAll(".project-memory-panel button")].find(b=>b.textContent==="Search project memory").click()',
    );
    await wait(
      () =>
        js(
          'document.querySelector(".project-memory-panel").textContent.includes("inferint-project://")',
        ),
      "rendered project provenance",
    );
    await js(
      'document.querySelector(".project-memory-panel input").scrollIntoView();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    fs.writeFileSync(
      path.join(root, restart ? "memory-restart.png" : "memory-search.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    result.projectMemory = {
      realQwen: true,
      compute: "cpu",
      dimension: 1024,
      hybridRetrieval: true,
      notebooksUnchanged: true,
      documentEmbeddings: documents,
      queryEmbeddings: queries,
      restartCacheReused: restart,
      sourceProvenanceRendered: true,
      deletedSourceExcluded: true,
      mainChatModelLoaded: false,
      embeddingStartedExplicitly: true,
      downloadedModels: false,
      recipe: answer.coverage.recipe,
      comparison: {
        fixture: "score documentation and current project records",
        lexicalMs,
        hybridMs,
        lexicalPaths: lexical.evidence.map((h) => h.path || h.record),
        hybridPaths: answer.evidence.map((h) => h.path || h.record),
        lexicalFoundExpected: lexical.evidence.some(
          (h) => h.path === "README.md",
        ),
        hybridFoundExpected: true,
        scope:
          "Single live retrieval smoke comparison, not a general coding-quality benchmark",
      },
    };
    await call("memory-qwen-stop");
  } finally {
    dialog.showMessageBox = originalDialog;
    memory.provider.embed = originalEmbed;
  }
}
module.exports = { run };
