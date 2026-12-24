'use strict';
// Channels desktop surface (master doc item 6): builds the ChannelService over
// the real vault and registers the channels-* IPC handlers. Adapters are built
// per configured channel from its platform — official-API adapters only (see
// docs/CHANNEL_ADAPTER_PLAN.md); credentials come from the vault, never config.
// Inbound messages route through the caller-provided invoke (the reviewed
// chat-input-add seam), never arbitrary IPC.
const path = require('node:path');
const { ChannelService } = require('./service.cjs');
const { SecretVault } = require('../storage/secret-vault.cjs');
const { createTelegramAdapter } = require('./telegram.cjs');
const { createDiscordAdapter } = require('./discord.cjs');
const { createSlackAdapter } = require('./slack.cjs');
const { createEmailAdapter } = require('./email.cjs');
const { createMatrixAdapter } = require('./matrix.cjs');
const { createIrcAdapter } = require('./irc.cjs');

// Build the official-API adapter for a configured channel row. `transports`
// lets tests inject mock connect/request; production uses the defaults.
function buildAdapter({ row, store, transports = {} }) {
  const stateDir = path.join(store.root, 'channels', row.id);
  const opts = { target: row.target || null, stateDir, ...transports };
  switch (row.platform) {
    case 'telegram': return createTelegramAdapter(opts);
    case 'discord': return createDiscordAdapter(opts);
    case 'slack': return createSlackAdapter(opts);
    case 'email': return createEmailAdapter({ ...opts, from: row.from || null });
    case 'matrix': return createMatrixAdapter({ ...opts, homeserverOverride: row.homeserver || null });
    case 'irc': return createIrcAdapter(opts);
    default: throw Error('No official-API adapter for platform: ' + String(row.platform));
  }
}

function register({ store, vault, handle, emit = () => {}, invoke, authorize = null, transports = {} }) {
  if (!store || typeof invoke !== 'function' || !vault) throw Error('channels desktop needs a store, a vault and an invoke dispatcher');
  const service = new ChannelService({ store, invoke, vault, authorize });
  service.adapterFor = (row) => buildAdapter({ row, store, transports });

  handle('channels-list', () => service.list());
  handle('channels-status', (p) => (p && p.id ? service.view(p.id) : service.list()));
  handle('channels-configure', (p) => { const v = service.configure(p); emit(); return v; });
  handle('channels-connect', async (p) => { const v = await service.connect(p.id); emit(); return v; });
  handle('channels-disconnect', async (p) => { const v = await service.disconnect(p.id); emit(); return v; });
  handle('channels-deliver', async (p) => service.deliver(p.id, { kind: p.kind, payload: p.payload }));
  // Store a channel credential in the vault under channel:<id> and return the
  // alias reference — the secret itself never travels in config or replies.
  handle('channels-credential-set', (p) => {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.secret !== 'string' || !p.secret)
      throw Error('channels-credential-set needs {id, secret}');
    const alias = SecretVault.alias('channel', p.id);
    vault.put(alias, p.secret);
    return { stored: true, alias };
  });

  return {
    service,
    status: () => ({ configured: service.config.length }),
    close: async () => { for (const row of service.list()) { try { await service.disconnect(row.id); } catch { /* honest best-effort */ } } },
  };
}

module.exports = { register, buildAdapter };