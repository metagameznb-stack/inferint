'use strict';
// Sources desktop surface (data-source add-on): registers the sources-* IPC
// handlers over the SourceConfig manager. Read-only connectors (Obsidian vault,
// SQLite, CSV) the assistant can search through cap_source_search; management
// stays on this desktop. The settings screen and the chat tool
// (cap_source_configure) share one SourceConfig, so list/add/remove behave
// identically wherever they are invoked. Changes persist atomically and
// re-index the live SourcesService through the injected apply callback.
function register({ store, handle, config }) {
  if (!store || !config || typeof config.list !== 'function') throw Error('sources desktop needs a store and a SourceConfig');

  handle('sources-list', () => config.list());
  handle('sources-configure', (p) => {
    if (!p || typeof p.action !== 'string') throw Error('sources-configure needs {action, ...}');
    switch (p.action) {
      case 'list': return config.list();
      case 'add': return config.add({ id: p.id, kind: p.kind, path: p.path });
      case 'remove': return config.remove(p.id);
      default: throw Error('Unknown sources-configure action: ' + String(p.action));
    }
  });

  return {
    config,
    status: () => ({ configured: config.list().length }),
  };
}

module.exports = { register };