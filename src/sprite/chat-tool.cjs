'use strict';
// UA-I01 stage 2.4: the chat-exposed image generation tool. A thin adapter
// over the sprite desktop authority — no new provider, no new generation
// path. The tool validates the request, delegates generation to the desktop's
// chat entry (saved reference + available backend, honest refusal otherwise),
// indexes the produced sheet in the artifact registry and returns a bounded
// descriptor the renderer presents inline in chat.
const fs = require('node:fs');
const path = require('node:path');

const TOOL_NAME = 'cap_image_generate';
const UUID = /^[a-f0-9-]{36}$/;

const tool = (name, description, properties, required) => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
  },
});

const TOOLS = [
  tool(
    TOOL_NAME,
    'Generate a sprite sheet image with the installed local image provider from the avatar reference image saved in Image Studio plus a style prompt. Produces a persistent PNG sheet indexed as a chat artifact and shown inline in this conversation. Runtime and output size depend on the configured workflow. Never substitutes another provider; if generation is unavailable it reports why. Use only when the user explicitly asks for an image.',
    {
      compute: {
        type: 'string',
        enum: ['cpu', 'gpu'],
        description: 'Only set when the user explicitly requests CPU or GPU for this image. Omit for automatic selection. Never changes chat placement.',
      },
      style: {
        type: 'string',
        maxLength: 500,
        description:
          'Character and style direction for the sheet, up to 500 characters.',
      },
    },
    ['style'],
  ),
];

// PNG IHDR: width/height are big-endian uint32 at offsets 16/20.
function pngSize(bytes) {
  if (
    bytes.length < 24 ||
    bytes.readUInt32BE(0) !== 0x89504e47 ||
    bytes.toString('latin1', 12, 16) !== 'IHDR'
  )
    return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

class SpriteChatTool {
  constructor({ desktop, registry, store, chat }) {
    // desktop(): late-bound sprite desktop (registered during boot).
    // registry(): late-bound artifact registry.
    // store: application store (data root).
    // chat(chatId): chat record lookup for ownership metadata.
    Object.assign(this, { desktop, registry, store, chat });
  }
  has(name) {
    return name === TOOL_NAME;
  }
  tools() {
    return this.desktop() ? TOOLS : [];
  }
  async call(name, args, { signal, context = {} } = {}) {
    if (name !== TOOL_NAME) throw Error('Unknown tool');
    const desktop = this.desktop();
    if (!desktop) throw Error('Image generation is unavailable in this build');
    const style = args?.style;
    if (typeof style !== 'string' || !style.trim() || style.length > 500)
      throw Error('Style must be 1-500 characters');
    if (args.compute !== undefined && !['cpu', 'gpu'].includes(args.compute))
      throw Error('Image compute must be cpu or gpu');
    signal?.throwIfAborted();
    const service = desktop.service;
    const onAbort = () => {
      try {
        // An abort during device selection must not cancel a different job.
        if (context.chatId && service.job?.chatId === context.chatId) service.cancel();
      } catch {}
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    let generated;
    try {
      generated = await desktop.generateFromChat(style, context.chatId, args.compute, signal);
    } finally {
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    signal?.throwIfAborted();
    const { avatarId } = generated;
    if (!UUID.test(avatarId))
      throw Error('Generation produced an invalid avatar id');
    const relative = path.posix.join('sprite-display', 'avatars', avatarId, 'sheet.png');
    const absolute = path.join(this.store.root, relative);
    const bytes = fs.readFileSync(absolute);
    const size = pngSize(bytes);
    if (!size) throw Error('Generated sheet is not a valid PNG');
    let title = 'Generated sprite sheet', frames = 12;
    try {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(path.dirname(absolute), 'manifest.json'), 'utf8'),
      );
      const count = manifest.columns * manifest.rows;
      if (Number.isInteger(count) && count > 0 && count <= 128) frames = count;
      if (typeof manifest.name === 'string' && manifest.name.trim())
        title = manifest.name.trim().slice(0, 100);
    } catch {}
    const conversation = this.chat?.(context.chatId) || null;
    const entry = this.registry().record({
      chatId: conversation?.id || null,
      projectId: conversation?.projectId || null,
      kind: 'output',
      name: title + '.png',
      relative,
      bytes: bytes.length,
    });
    return {
      ok: true,
      artifactId: entry.id,
      name: entry.name,
      format: 'image/png',
      width: size.width,
      height: size.height,
      frames,
      ...(generated.backend ? { imageBackend: generated.backend } : {}),
      message:
        'Sprite sheet generated and saved to the artifact registry. It is displayed inline in this conversation.',
    };
  }
}

module.exports = { SpriteChatTool, TOOL_NAME, pngSize };