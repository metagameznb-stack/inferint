"use strict";
// Live, explicit creation through the harness service. References remain local;
// a fresh disposable profile/output is mandatory. No production setup is changed.
const fs = require("node:fs"),
  path = require("node:path"),
  { SpriteService } = require("../src/sprite/service.cjs");
async function run() {
  const [output, ...references] = process.argv.slice(2);
  if (!output || references.length < 1 || references.length > 4)
    throw Error(
      "Use: node scripts/qualify-tiny-sprite.cjs NEW_OUTPUT_FOLDER REFERENCE [REFERENCE ...]",
    );
  const root = path.resolve(output);
  if (fs.existsSync(root)) throw Error("Choose a new output folder");
  const profile = require(
      "../resources/sprite/workflows/bk-sdm-tiny-" +
        references.length +
        "ref.json",
    ),
    start = performance.now();
  const service = new SpriteService({
    root,
    decode: (bytes, info) => info.width === 1024 && info.height === 512,
    generators: {
      comfyui: require("../src/sprite/generators/comfyui.cjs").create(),
    },
    changed: (s) => {
      if (s.job) console.log(s.job.phase);
    },
  });
  service.configure(profile);
  const input = references.map((file) => {
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 5 * 1024 ** 2)
      throw Error("Choose ordinary PNG/JPEG references up to 5 MiB");
    return { bytes: fs.readFileSync(file) };
  });
  await service.generate(input, "friendly pixel art videogame portrait");
  const avatar = service.load(service.config.activeId);
  fs.writeFileSync(path.join(root, "sheet.png"), avatar.image);
  fs.writeFileSync(
    path.join(root, "manifest.json"),
    JSON.stringify(avatar.manifest, null, 2),
  );
  const result = {
    schema: "inferint.tiny-sprite-live/1",
    passed: true,
    realModel: true,
    harnessService: true,
    referenceCount: references.length,
    activeId: service.config.activeId,
    milliseconds: performance.now() - start,
    bytes: avatar.image.length,
    output: root,
  };
  fs.writeFileSync(
    path.join(root, "qualification.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
}
run().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
