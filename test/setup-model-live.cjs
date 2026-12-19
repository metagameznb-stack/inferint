"use strict";
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { install, models } = require("../src/deployment/setup-model.cjs");
async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "inferint-model-"));
  try {
    const base = {
      root,
      confirm: async () => {
        throw Error("Unexpected download");
      },
      inspectFit: async () => {
        const d = await fs.statfs(root);
        return { disk: d.bavail * d.bsize, ram: os.freemem() };
      },
    };
    if (process.env.INFERINT_MODEL_DIR)
      for (const model of models) {
        const file = path.resolve(
          process.env.INFERINT_MODEL_DIR,
          model.filename,
        );
        assert.deepEqual(
          await install({
            ...base,
            id: model.id,
            profiles: [{ args: ["--model", file] }],
          }),
          { file, reused: true },
        );
        console.log("Verified saved profile", model.name);
      }
    if (process.argv.includes("--download")) {
      const id = "qwen3-06b";
      const result = await install({
        ...base,
        id,
        confirm: async (m) => {
          console.log(m.name, m.license, m.downloadBytes, m.fit);
          return true;
        },
      });
      assert.equal(result.reused, false);
      assert.deepEqual(await install({ ...base, id }), {
        file: result.file,
        reused: true,
      });
      console.log("Verified download and reuse");
    } else if (!process.env.INFERINT_MODEL_DIR)
      throw Error("Specify INFERINT_MODEL_DIR or --download");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e.message, e.cause?.code);
  process.exitCode = 1;
});
