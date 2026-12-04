"use strict";
// Read this repository's actual source without model inference or project code
// execution. All derived data is written to a fresh disposable cache directory.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { ProjectCode } = require("../src/projects/code/service.cjs"),
  { CodingWorkspace } = require("../src/tasks/workspace.cjs"),
  { approvePolicy } = require("../src/execution/policy.cjs");
async function main() {
  const repository = path.resolve(__dirname, ".."),
    root = path.join(repository, "src"),
    data = path.join(
      repository,
      ".cache",
      "project-code-repository-" + crypto.randomUUID(),
    );
  fs.mkdirSync(data, { recursive: true });
  const config = {
    projectMap: true,
    chatId: "repository-review",
    root,
    commands: [],
    verifications: [],
    verificationPins: { schema: "harbor.verification-pins/1", files: [] },
  };
  config.approval = approvePolicy(config);
  const options = {
    root: data,
    watch: false,
    resolve: async () => ({
      projectId: "actual-repository",
      taskId: "source-review",
      specRevision: 1,
      workspace: new CodingWorkspace({
        config,
        taskId: "source-review",
        dataRoot: data,
      }),
    }),
  };
  let index = new ProjectCode(options);
  const start = Date.now();
  try {
    const cold = await index.act("repository-review", "map"),
      warm = await index.act("repository-review", "map"),
      refs = await index.act("repository-review", "references", {
        query: "ProjectCode",
      });
    if (!refs.definitions.some((r) => r.path === "projects/code/service.cjs"))
      throw Error("Actual project declaration not mapped");
    const hit = refs.matches.find((r) => r.path === "main.cjs");
    if (!hit) throw Error("Actual app consumer not found");
    const excerpt = await index.act("repository-review", "excerpt", {
      path: hit.path,
      line: hit.line,
      sha256: hit.sha256,
    });
    if (excerpt.sha256 !== hit.sha256)
      throw Error("Current excerpt hash differs");
    if (cold.parsedFiles !== warm.parsedFiles)
      throw Error("Unchanged actual source was reparsed");
    index.close();
    index = new ProjectCode(options);
    const reopened = await index.act("repository-review", "map");
    if (reopened.parsedFiles !== 0)
      throw Error("Unchanged cache was not reusable after reopening");
    const result = {
      passed: true,
      actualRepository: true,
      sourceRoot: "src",
      coverage: cold.coverage,
      parsedCold: cold.parsedFiles,
      parsedWarm: warm.parsedFiles,
      reopenedParsed: reopened.parsedFiles,
      warmReused: true,
      restartReused: true,
      definitionFound: true,
      appConsumerFound: true,
      currentExcerptHashVerified: true,
      seconds: (Date.now() - start) / 1000,
      freeMemoryGiB: Math.round(require("node:os").freemem() / 1024 ** 3),
      modelInferenceCalls: 0,
    };
    fs.writeFileSync(
      path.join(data, "result.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify({ ...result, artifacts: data }, null, 2));
  } finally {
    index.close();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { main };
