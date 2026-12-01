"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  C = require("../src/sprite/generators/comfyui.cjs");
test("ready tiny profiles bind every uploaded image/mask and retain a separate off-device local workflow", () => {
  for (let n = 1; n <= 4; n++) {
    const p = require(
        "../resources/sprite/workflows/bk-sdm-tiny-" + n + "ref.json",
      ),
      canonical = C.validate(p);
    assert.equal(canonical.strategy, "anchor-rig");
    assert.equal(canonical.referenceNodes.length, n);
    assert.equal(
      canonical.workflow["10"].class_type,
      "InferintTinySpriteSheet",
    );
    assert.equal(Object.keys(canonical.workflow).length, n + 2);
    assert.equal(canonical.endpoint, "http://127.0.0.1:8190");
  }
});
test("tiny presets cannot degrade into direct atlas requests, hidden static references or understated budgets", () => {
  const p = require("../resources/sprite/workflows/bk-sdm-tiny-1ref.json");
  assert.throws(
    () => C.validate({ ...p, strategy: "direct-atlas" }),
    /dedicated strategy/,
  );
  const ref = structuredClone(p);
  ref.workflow["10"].inputs.reference = ["2", 0];
  assert.throws(() => C.validate(ref), /connection|reference/);
  const extra = structuredClone(p);
  extra.workflow["2"] = {
    class_type: "LoadImage",
    inputs: { image: "not-uploaded.png" },
  };
  extra.workflow["10"].inputs.reference2 = ["2", 0];
  assert.throws(() => C.validate(extra), /only explicit/);
  assert.throws(
    () => C.validate({ ...p, budget: { ...p.budget, vramMiB: 1024 } }),
    /headroom/,
  );
});
test("anchor strategy sends a single-character prompt and explicit references rather than a 32-scene atlas instruction", async () => {
  const p = structuredClone(
    require("../resources/sprite/workflows/bk-sdm-tiny-1ref.json"),
  );
  p.budget = { compute: "cpu", ramMiB: 10240, vramMiB: 0 };
  p.workflow["10"].inputs.compute = "cpu";
  const image = require("./fixtures/sprite-kit.cjs").png();
  let submitted;
  const adapter = C.create({
    freeMemory: () => 32 * 1024 ** 3,
    fetchImpl: async (url, options) => {
      let data;
      if (url.endsWith("/system_stats")) data = { devices: [{ type: "cpu" }] };
      else if (url.endsWith("/upload/image"))
        data = {
          name: options.body.get("image").name,
          subfolder: "inferint-sprites",
          type: "input",
        };
      else if (url.endsWith("/prompt")) {
        submitted = JSON.parse(options.body);
        data = { prompt_id: "anchor-job" };
      } else if (url.endsWith("/history/anchor-job"))
        data = {
          "anchor-job": {
            status: { completed: true, status_str: "success" },
            outputs: {
              20: {
                images: [
                  {
                    filename: "sheet.png",
                    subfolder: "inferint-sprites",
                    type: "output",
                  },
                ],
              },
            },
          },
        };
      else if (url.includes("/view?")) return new Response(image);
      else throw Error("Unexpected route");
      return Response.json(data);
    },
  });
  const bytes = await adapter.generate(p, {
    references: [{ bytes: image }],
    style: "brass ears",
    prompt: require("../src/sprite/manifest.cjs").GENERATION_PROMPT,
    signal: new AbortController().signal,
  });
  assert.deepEqual(bytes, image);
  assert.match(submitted.prompt["10"].inputs.text, /portrait sprite/);
  assert.match(submitted.prompt["10"].inputs.text, /brass ears/);
  assert.doesNotMatch(
    submitted.prompt["10"].inputs.text,
    /8 columns|Frames 0-7/,
  );
  assert.match(submitted.prompt["1"].inputs.image, /^inferint-sprites\//);
});
