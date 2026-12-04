"use strict";
// Avatar manifests contain data only: no scripts, remote images or file traversal.
const REQUIRED = ["idle", "talk", "blink", "thinking", "success", "error"];
const ALIASES = { working: "thinking", warning: "error" };
const LIMITS = Object.freeze({
  imageBytes: 5 * 1024 ** 2,
  manifestBytes: 64 * 1024,
  frames: 128,
  avatars: 32,
});
function leaf(name) {
  if (
    typeof name !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,150}\.png$/.test(name) ||
    name.includes("..")
  )
    throw Error("The sheet must be a PNG filename in the manifest folder");
  return name;
}
function manifest(input, dimensions) {
  if (
    !input ||
    input.schema !== "inferint.sprite-sheet/1" ||
    typeof input !== "object" ||
    Array.isArray(input)
  )
    throw Error("Use an inferint.sprite-sheet/1 manifest");
  const presentation = input.presentation ?? "animated";
  if (!["animated", "static"].includes(presentation))
    throw Error("Use animated or static presentation");
  for (const k of ["frameWidth", "frameHeight", "columns", "rows"])
    if (
      !Number.isInteger(input[k]) ||
      input[k] < 1 ||
      input[k] > (k.startsWith("frame") ? 512 : 32)
    )
      throw Error("Invalid sprite grid");
  if (
    input.columns * input.rows > LIMITS.frames ||
    input.frameWidth * input.columns > 4096 ||
    input.frameHeight * input.rows > 4096
  )
    throw Error("Sprite sheet exceeds the 128-frame / 4096-pixel budget");
  if (
    dimensions &&
    (dimensions.width !== input.frameWidth * input.columns ||
      dimensions.height !== input.frameHeight * input.rows)
  )
    throw Error("PNG dimensions do not match the frame grid");
  if (
    !input.sequences ||
    typeof input.sequences !== "object" ||
    Array.isArray(input.sequences) ||
    Object.keys(input.sequences).length > 32
  )
    throw Error("Invalid animation sequences");
  const sequences = Object.create(null);
  for (const [name, s] of Object.entries(input.sequences)) {
    if (
      !/^[a-z][a-z0-9_-]{0,31}$/.test(name) ||
      !s ||
      !Array.isArray(s.frames) ||
      !s.frames.length ||
      s.frames.length > 128 ||
      s.frames.some(
        (n) => !Number.isInteger(n) || n < 0 || n >= input.columns * input.rows,
      ) ||
      !Number.isFinite(s.fps) ||
      s.fps < 1 ||
      s.fps > 24 ||
      typeof s.loop !== "boolean"
    )
      throw Error("Invalid frame sequence: " + name);
    sequences[name] = { frames: [...s.frames], fps: s.fps, loop: s.loop };
  }
  for (const name of REQUIRED)
    if (!Object.hasOwn(sequences, name))
      throw Error("Missing sequence: " + name);
  if (
    presentation === "static" &&
    (input.columns !== 1 ||
      input.rows !== 1 ||
      Object.values(sequences).some((s) => s.frames.some((n) => n !== 0)))
  )
    throw Error("Static avatars must contain one image cell");
  return {
    schema: "inferint.sprite-sheet/1",
    name:
      typeof input.name === "string"
        ? input.name.trim().slice(0, 100) || "Avatar"
        : "Avatar",
    image: leaf(input.image),
    frameWidth: input.frameWidth,
    frameHeight: input.frameHeight,
    columns: input.columns,
    rows: input.rows,
    sequences,
    ...(presentation === "static" ? { presentation } : {}),
  };
}
function still(name, width, height) {
  return manifest({
    schema: "inferint.sprite-sheet/1",
    name,
    image: "sheet.png",
    frameWidth: width,
    frameHeight: height,
    columns: 1,
    rows: 1,
    presentation: "static",
    sequences: Object.fromEntries(
      REQUIRED.map((name) => [name, { frames: [0], fps: 1, loop: true }]),
    ),
  });
}
function target() {
  let offset = 0;
  const sequences = {};
  for (const [name, count, fps, loop] of [
    ["idle", 8, 8, true],
    ["talk", 6, 12, true],
    ["blink", 4, 12, false],
    ["thinking", 6, 8, true],
    ["success", 4, 10, false],
    ["error", 4, 8, false],
  ]) {
    sequences[name] = {
      frames: Array.from({ length: count }, () => offset++),
      fps,
      loop,
    };
  }
  return {
    schema: "inferint.sprite-sheet/1",
    name: "Local avatar",
    image: "sheet.png",
    frameWidth: 128,
    frameHeight: 128,
    columns: 8,
    rows: 4,
    sequences,
  };
}
const GENERATION_PROMPT =
  "Create one transparent PNG sprite atlas, exactly 1024 by 512 pixels: 8 columns by 4 rows of 128-pixel square cells, no borders, labels or gutters. Consistent 16-bit pixel-art character, limited palette, same identity, proportions, clothing, lighting and baseline from the supplied reference images in every cell. Read frames left to right then top to bottom. Frames 0-7 idle breathing; 8-13 talking mouth cycle; 14-17 blink; 18-23 thinking/working; 24-27 success; 28-31 error/warning. Small coherent movement within each cell; leave transparent margins. No text. Reference conditioning must preserve the character; do not replace the references with a text-only character description.";
const ANCHOR_PROMPT =
  "16-bit pixel art portrait sprite, frontal upper body, centered character, preserve the reference appearance and clothing, limited palette, clean silhouette, plain background, crisp pixel edges";
module.exports = {
  manifest,
  leaf,
  target,
  REQUIRED,
  ALIASES,
  LIMITS,
  GENERATION_PROMPT,
  ANCHOR_PROMPT,
  still,
};
