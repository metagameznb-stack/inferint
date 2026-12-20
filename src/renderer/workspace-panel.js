'use strict';
// Projects workspaces and the central artifact browser. Read-oriented panels:
// they list indexed metadata and offer explicit reveal/associate actions.
// All data comes from the host via allowlisted IPC; nothing here touches files.
(() => {
  const node = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const fmtBytes = (n) => {
    if (!Number.isFinite(n) || n < 0) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 ** 2) return (n / 1024).toFixed(1) + ' KiB';
    if (n < 1024 ** 3) return (n / 1024 ** 2).toFixed(1) + ' MiB';
    return (n / 1024 ** 3).toFixed(2) + ' GiB';
  };
  const fmtDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return '—';
    }
  };
  let projectsCache = null;
  let artifactsCache = null;

  async function loadProjects(call) {
    projectsCache = await call('project-workspaces');
    return projectsCache;
  }
  async function loadArtifacts(call, filter = {}) {
    artifactsCache = await call('artifacts-list', filter);
    return artifactsCache;
  }

  function artifactRow(entry, { call, refresh, projects }) {
    const row = node('div', 'artifact-row');
    const main = node('div', 'artifact-main');
    main.append(node('strong', null, entry.name), node('small', null, `${entry.kind} · ${fmtBytes(entry.bytes)} · ${fmtDate(entry.at || entry.updated)}`));
    const meta = node('div', 'artifact-meta');
    meta.append(node('span', null, entry.chatTitle || 'unattributed conversation'));
    if (entry.projectName) meta.append(node('span', 'tag', entry.projectName));
    else meta.append(node('span', 'muted', 'no project'));
    if (entry.exists === false) meta.append(node('span', 'error', 'file missing'));
    main.append(meta);
    row.append(main);
    const actions = node('div', 'artifact-actions');
    const reveal = node('button', 'Reveal');
    reveal.type = 'button';
    reveal.disabled = entry.exists === false;
    reveal.onclick = async () => {
      try {
        await call('artifact-reveal', { id: entry.id });
      } catch (e) {
        notice(e.message);
      }
    };
    actions.append(reveal);
    if (projects) {
      const select = node('select');
      select.setAttribute('aria-label', 'Associate with project');
      select.append(node('option', '— no project —'));
      select.value = '';
      for (const p of projects) select.append(node('option', p.name, p.id));
      if (entry.projectId) select.value = entry.projectId;
      select.onchange = async () => {
        try {
          await call('artifact-associate', { id: entry.id, projectId: select.value || null });
          await refresh();
        } catch (e) {
          notice(e.message);
          select.value = entry.projectId || '';
        }
      };
      actions.append(select);
    }
    row.append(actions);
    return row;
  }
  function notice(message) {
    const box = document.getElementById('notice');
    if (box) {
      box.textContent = message;
      box.hidden = !message;
    }
  }

  function renderProjects(host, { state, call, refresh, openChat }) {
    host.replaceChildren();
    const intro = node('div', 'section-intro');
    intro.append(
      node('h2', null, 'Project workspaces'),
      node('p', null, 'Every project with its conversations, bound coding tasks and indexed artifacts. Files stay where they were created; this view only indexes them.'),
    );
    host.append(intro);
    const toolbar = node('div', 'profile-actions');
    const reload = node('button', 'Refresh');
    reload.type = 'button';
    reload.onclick = async () => {
      try {
        await loadProjects(call);
        await refresh();
      } catch (e) {
        notice(e.message);
      }
    };
    toolbar.append(reload);
    host.append(toolbar);
    const list = node('div');
    const projects = projectsCache || [];
    if (!projects.length)
      list.append(node('p', 'muted', 'No projects yet. Plan one from a conversation with “Plan a coding project”.'));
    for (const p of projects) {
      const card = node('article', 'card');
      const head = node('div', 'server-head');
      const title = node('div');
      title.append(node('h3', null, p.name || 'Untitled project'), node('small', null, `${p.status} · spec r${p.specRevision} · updated ${fmtDate(p.updated || null)}`));
      head.append(title, node('span', 'tag', p.status));
      card.append(head);
      const conversations = node('div');
      conversations.append(node('h4', null, 'Conversations'));
      if (!p.conversations?.length) conversations.append(node('p', 'muted', 'None attached.'));
      for (const c of p.conversations || []) {
        const b = node('button', 'link', c.title);
        b.type = 'button';
        b.onclick = () => openChat(c.id);
        conversations.append(b);
      }
      card.append(conversations);
      const tasks = node('div');
      tasks.append(node('h4', null, 'Coding workspaces'));
      if (!p.tasks?.length) tasks.append(node('p', 'muted', 'No bound tasks yet.'));
      for (const t of p.tasks || []) {
        const row = node('div', 'artifact-row');
        row.append(node('div', 'artifact-main', node('strong', null, 'Task ' + String(t.taskId).slice(0, 8)), node('small', null, t.root || 'workspace not configured')));
        const actions = node('div', 'artifact-actions');
        if (t.root) {
          const reveal = node('button', 'Reveal folder');
          reveal.type = 'button';
          reveal.onclick = async () => {
            try {
              await call('workspace-reveal', { taskId: t.taskId });
            } catch (e) {
              notice(e.message);
            }
          };
          actions.append(reveal);
        }
        row.append(actions);
        tasks.append(row);
      }
      card.append(tasks);
      const codingSettings = node('div');
      codingSettings.append(node('h4', null, 'Coding settings'));
      codingSettings.append(node('p', 'muted', 'Optional defaults and references for this project. Chat continues normally without them; coding authority still comes from approved coding tasks.'));
      const wsInput = node('input');
      wsInput.value = p.settings?.workspaceRoot || '';
      wsInput.placeholder = 'Workspace folder (absolute path)';
      const chooseFolder = node('button', 'Choose folder');
      chooseFolder.type = 'button';
      chooseFolder.onclick = async () => {
        try {
          const chosen = await call('task-pick-workspace');
          if (chosen) wsInput.value = chosen;
        } catch (e) {
          notice(e.message);
        }
      };
      const langInput = node('input');
      langInput.value = p.settings?.language || '';
      langInput.placeholder = 'Preferred language, e.g. TypeScript';
      const repoInput = node('input');
      repoInput.value = p.settings?.repository || '';
      repoInput.placeholder = 'GitHub repository, e.g. owner/name or clone URL';
      const saveSettings = node('button', 'Save coding settings');
      saveSettings.type = 'button';
      saveSettings.onclick = async () => {
        try {
          await call('project-settings', { projectId: p.id, expectedRevision: p.revision, workspaceRoot: wsInput.value.trim() || null, language: langInput.value.trim(), repository: repoInput.value.trim() || null });
          await loadProjects(call);
          await refresh();
        } catch (e) {
          notice(e.message);
        }
      };
      const wrap = (text, input) => { const l = node('label', text); l.append(input); return l; };
      codingSettings.append(wrap('Workspace location', wsInput), chooseFolder, wrap('Preferred language', langInput), wrap('GitHub repository', repoInput), saveSettings);
      const references = p.settings?.references || [];
      const refsBox = node('div');
      refsBox.append(node('h4', null, `Reference artifacts (${references.length})`));
      if (!references.length) refsBox.append(node('p', 'muted', 'Attach spec sheets or documents for this project to consult.'));
      for (const ref of references) {
        const row = node('div', 'artifact-row');
        row.append(node('div', 'artifact-main', node('strong', null, ref.name), node('small', null, `${fmtBytes(ref.size)} · ${fmtDate(ref.addedAt)}`)));
        refsBox.append(row);
      }
      const attach = node('button', 'Attach reference');
      attach.type = 'button';
      attach.onclick = async () => {
        try {
          const r = await call('project-attach-reference', { projectId: p.id, expectedRevision: p.revision });
          if (r && !r.cancelled) {
            await loadProjects(call);
            await refresh();
          }
        } catch (e) {
          notice(e.message);
        }
      };
      const openRefs = node('button', 'Open references folder');
      openRefs.type = 'button';
      openRefs.onclick = async () => {
        try {
          await call('project-references-folder', { projectId: p.id });
        } catch (e) {
          notice(e.message);
        }
      };
      refsBox.append(attach, openRefs);
      card.append(codingSettings, refsBox);
      const artifacts = node('div');
      artifacts.append(node('h4', null, `Artifacts (${p.artifacts?.length || 0})`));
      if (!p.artifacts?.length) artifacts.append(node('p', 'muted', 'No indexed files for this project yet.'));
      for (const a of p.artifacts || [])
        artifacts.append(artifactRow(a, { call, refresh: async () => { await loadProjects(call); await refresh(); }, projects: null }));
      card.append(artifacts);
      list.append(card);
    }
    host.append(list);
  }

  function renderArtifacts(host, { state, call, refresh, projects }) {
    host.replaceChildren();
    const intro = node('div', 'section-intro');
    intro.append(
      node('h2', null, 'Artifacts'),
      node('p', null, 'One location for every file Inferint produced or received across all conversations — outputs, imports and exports — indexed with its conversation and project.'),
    );
    host.append(intro);
    const toolbar = node('div', 'profile-actions');
    const filter = node('select');
    filter.setAttribute('aria-label', 'Filter artifacts');
    filter.append(node('option', 'All conversations', ''));
    for (const c of state.chats || []) filter.append(node('option', c.title || 'Untitled', c.id));
    filter.onchange = async () => {
      try {
        await loadArtifacts(call, filter.value ? { chatId: filter.value } : {});
        render();
      } catch (e) {
        notice(e.message);
      }
    };
    const projectFilter = node('select');
    projectFilter.setAttribute('aria-label', 'Filter by project');
    projectFilter.append(node('option', 'All projects', ''));
    for (const p of projects || []) projectFilter.append(node('option', p.name, p.id));
    projectFilter.onchange = async () => {
      try {
        const q = {};
        if (projectFilter.value) q.projectId = projectFilter.value;
        if (filter.value) q.chatId = filter.value;
        await loadArtifacts(call, q);
        render();
      } catch (e) {
        notice(e.message);
      }
    };
    const openFolder = node('button', 'Open artifacts folder');
    openFolder.type = 'button';
    openFolder.onclick = async () => {
      try {
        await call('artifacts-folder');
      } catch (e) {
        notice(e.message);
      }
    };
    const reload = node('button', 'Refresh');
    reload.type = 'button';
    reload.onclick = async () => {
      try {
        await loadArtifacts(call);
        await refresh();
      } catch (e) {
        notice(e.message);
      }
    };
    toolbar.append(filter, projectFilter, openFolder, reload);
    host.append(toolbar);
    const list = node('div', 'card');
    const entries = artifactsCache || [];
    if (!entries.length) list.append(node('p', 'muted', 'No artifacts indexed yet. Files created with the file tool and imported attachments appear here automatically.'));
    for (const a of entries)
      list.append(artifactRow(a, { call, refresh: async () => { await loadArtifacts(call); await refresh(); }, projects }));
    host.append(list);
  }

  function render() {
    const projectsHost = document.getElementById('project-workspace-list');
    const artifactsHost = document.getElementById('artifact-list');
    if (projectsHost && !projectsHost.children.length) renderPlaceholder(projectsHost);
    if (artifactsHost && !artifactsHost.children.length) renderPlaceholder(artifactsHost);
  }
  function renderPlaceholder(host) {
    host.replaceChildren(node('p', 'muted', 'Loading…'));
  }

  window.InferintWorkspacePanels = {
    async show(view, context) {
      const { state, call, refresh, openChat } = context;
      const projects = projectsCache || (await loadProjects(call).catch(() => []));
      if (view === 'projects') {
        const host = document.getElementById('project-workspace-list');
        if (host) renderProjects(host, { state, call, refresh, openChat });
        return;
      }
      if (view === 'artifacts') {
        if (!artifactsCache) await loadArtifacts(call).catch(() => []);
        const host = document.getElementById('artifact-list');
        if (host) renderArtifacts(host, { state, call, refresh, projects });
      }
    },
    invalidate() {
      projectsCache = null;
      artifactsCache = null;
    },
  };
})();