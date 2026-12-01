"use strict";
// Synthetic colored cells for decoder/transport tests, not a generated avatar.
const zlib = require("node:zlib");
function crc(b) {
  let c = 0xffffffff;
  for (const byte of b) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function png(width = 1024, height = 512) {
  function chunk(type, data) {
    const t = Buffer.from(type),
      out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length);
    t.copy(out, 4);
    data.copy(out, 8);
    out.writeUInt32BE(crc(Buffer.concat([t, data])), out.length - 4);
    return out;
  }
  const h = Buffer.alloc(13);
  h.writeUInt32BE(width);
  h.writeUInt32BE(height, 4);
  h[8] = 8;
  h[9] = 6;
  const pixels = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = y * (width * 4 + 1) + 1 + x * 4;
      pixels[at] = (Math.floor(x / 128) * 31) % 256;
      pixels[at + 1] = (Math.floor(y / 128) * 61) % 256;
      pixels[at + 2] = 140;
      pixels[at + 3] = 200;
    }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", h),
    chunk("IDAT", zlib.deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function profile(endpoint = "http://127.0.0.1:8188") {
  return {
    schema: "inferint.sprite-generator/1",
    adapter: "comfyui",
    endpoint,
    referenceNodes: ["1"],
    promptNode: "2",
    sizeNode: "3",
    outputNode: "9",
    budget: { compute: "cpu", ramMiB: 1024, vramMiB: 0 },
    workflow: {
      1: { class_type: "LoadImage", inputs: { image: "reference.png" } },
      2: {
        class_type: "CLIPTextEncode",
        inputs: { text: "fixture prompt", clip: ["8", 1] },
      },
      3: {
        class_type: "ImageScale",
        inputs: {
          image: ["1", 0],
          width: 1024,
          height: 512,
          upscale_method: "nearest-exact",
          crop: "disabled",
        },
      },
      4: {
        class_type: "VAEEncode",
        inputs: { pixels: ["3", 0], vae: ["8", 2] },
      },
      5: {
        class_type: "KSampler",
        inputs: {
          model: ["8", 0],
          positive: ["2", 0],
          negative: ["7", 0],
          latent_image: ["4", 0],
          steps: 8,
          seed: 1,
          cfg: 2,
          sampler_name: "euler",
          scheduler: "normal",
          denoise: 0.4,
        },
      },
      6: {
        class_type: "VAEDecode",
        inputs: { samples: ["5", 0], vae: ["8", 2] },
      },
      7: {
        class_type: "CLIPTextEncode",
        inputs: { text: "fixture negative", clip: ["8", 1] },
      },
      8: {
        class_type: "CheckpointLoaderSimple",
        inputs: { ckpt_name: "fixture-only.safetensors" },
      },
      9: {
        class_type: "SaveImage",
        inputs: { images: ["6", 0], filename_prefix: "fixture" },
      },
    },
  };
}
module.exports = { png, profile };
