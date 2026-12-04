"use strict";
// All facial pixels come from the image model. Packing only resizes whole frames.
const cases = [
  ["neutral", "A neutral relaxed expression, eyes open, lips gently closed."],
  [
    "talk-small",
    "Change only the mouth to a slightly parted natural speaking mouth.",
  ],
  [
    "talk-open",
    "Change only the mouth to a natural modest open ah speaking shape, with a small dark interior and a little upper teeth visible.",
  ],
  ["talk-round", "Change only the mouth to a small rounded oh speaking shape."],
  ["blink-half", "Change only the eyes to half-closed eyelids during a blink."],
  [
    "blink-closed",
    "Close BOTH eyes COMPLETELY with natural closed eyelids. Change only the eyes and eyelids.",
  ],
  [
    "thinking-left",
    "Show a thoughtful expression, eyes glancing slightly to her left. Keep the head still.",
  ],
  [
    "thinking-right",
    "Show a thoughtful expression, eyes glancing slightly to her right. Keep the head still.",
  ],
  [
    "smile-small",
    "Show a small warm smile with slightly raised mouth corners.",
  ],
  [
    "smile-wide",
    "Show a warm happy smile with a little teeth visible. Preserve natural anatomy.",
  ],
  [
    "concern",
    "Show mild concern with slightly raised inner eyebrows and lips gently closed.",
  ],
  [
    "alert",
    "Show an attentive surprised expression with slightly raised eyebrows and lips slightly parted.",
  ],
];
function prompts(style = "") {
  return cases.map(([name, expression], i) => ({
    name,
    prompt:
      i === 0
        ? "Create ONE detailed pixel-art adventure-game bust portrait of the character in image 1. Preserve recognizable appearance, hair, clothing and defining features from the supplied references. The final reference is only a rendering-style example; do not copy its character. Fine crisp pixel clusters, clean delicate outlines, rich controlled shading, natural facial anatomy. Front facing, head upright, shoulders level, centered full hair silhouette, flat dark charcoal background. " +
          expression +
          " One portrait only, no grid, labels, text, photograph or collage. " +
          style
        : "Edit this exact pixel-art portrait. " +
          expression +
          " Preserve the same character, facial proportions, nose, chin, head position, hairstyle, clothing, jewelry, body pose, lighting, canvas, framing, detailed pixel-art style and dark background. One portrait only. Do not add any new accessories.",
  }));
}
function manifest(name = "Generated avatar") {
  const seq = (frames, fps, loop) => ({ frames, fps, loop });
  return {
    schema: "inferint.sprite-sheet/1",
    name,
    image: "sheet.png",
    frameWidth: 256,
    frameHeight: 256,
    columns: 4,
    rows: 3,
    sequences: {
      idle: seq([0, 0, 0, 4, 5, 4, 0, 0], 3, true),
      talk: seq([0, 1, 2, 1, 3, 1], 8, true),
      blink: seq([0, 4, 5, 4, 0], 10, false),
      thinking: seq([6, 0, 7, 0], 3, true),
      success: seq([8, 9, 8], 4, false),
      error: seq([10, 11, 10], 4, false),
    },
  };
}
module.exports = { cases, prompts, manifest };
