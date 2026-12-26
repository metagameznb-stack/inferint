'use strict';
/* Journey dashboard — orientation tours for everything beyond the basics.
   Each card is an orientation tour, not a setup wizard: "here's the page this
   lives in" + "here's what you need to do to get good use out of it".
   Light progress (which tours the user has seen) persists in localStorage.
   Design: docs/EXPANDED_SETUP_JOURNEY.md */
window.InferintJourney = (function () {
  'use strict';
  const TOURS_KEY = 'inferint.journey.tours.v1';

  /* Ordered walkthrough groups (design spec §3). `view` navigates to a view;
     `dialog:'automations'` opens the automations dialog instead. */
  const TOURS = [
    { id: 'research', title: 'Deep research pipelines', view: 'web', viewLabel: 'Web research',
      blurb: 'Turn a topic into a cited briefing on a schedule.',
      how: 'Run an investigation now from Web research. For a recurring pipeline, set the topic and cadence under Automations so each run researches the web, writes a cited report and delivers it where you choose.' },
    { id: 'runners', title: 'Managed runners & model control', view: 'runners', viewLabel: 'Model servers',
      blurb: 'Let Inferint start, restart and recover a model server it owns.',
      how: 'Create a launch profile for a local server, then turn on automatic startup and recovery so it survives crashes and sign-in.' },
    { id: 'memory', title: 'Semantic memory', view: 'memory', viewLabel: 'Memory Spaces',
      blurb: 'Remember by meaning, not just keywords.',
      how: 'Create a space, add notes or imports, then build an embedding generation and switch retrieval to hybrid so search matches by meaning.' },
    { id: 'automations', title: 'Automations & scheduled work', dialog: 'automations', viewLabel: 'Automations',
      blurb: 'Put work on a schedule and let it run unattended.',
      how: 'Open Automations to create a scheduled job, review what it may do, and approve each run. Results land back in the conversation.' },
    { id: 'channels', title: 'Channels & remote access', view: 'channels', viewLabel: 'Channels',
      blurb: 'Reach your assistant from other devices and platforms.',
      how: 'Connect a platform or share a protected workspace. Credentials stay in the OS-protected vault and never appear in config or logs.' },
    { id: 'projects', title: 'Projects & autonomous coding', view: 'projects', viewLabel: 'Projects',
      blurb: 'Run reviewed coding tasks with milestones and evidence.',
      how: 'Start a project, review the plan and milestones, then run tasks one at a time. Review every change in the Git worktree before keeping it.' },
    { id: 'studio', title: 'Image studio & avatars', view: 'studio', viewLabel: 'Image studio',
      blurb: 'Generate images and build your avatar.',
      how: 'Open the studio to generate images, or use the mode toggle to create an avatar or sprite with the built-in local workflow.' },
    { id: 'backup', title: 'Backup, recovery & deployment', view: 'health', viewLabel: 'Dashboard',
      blurb: 'Save, restore and move your setup safely.',
      how: 'Use session bundles and the recovery tools to snapshot and restore conversations and configuration before moving to a new computer.' }
  ];

  function loadSeen() {
    try { return JSON.parse(window.localStorage.getItem(TOURS_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function saveSeen(seen) {
    try { window.localStorage.setItem(TOURS_KEY, JSON.stringify(seen)); } catch (e) { /* storage blocked — progress just won't persist */ }
  }

  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function render(container, opts) {
    if (!container) return;
    const o = opts || {};
    const seen = loadSeen();
    container.replaceChildren();

    const intro = el('div', null, 'section-intro');
    intro.append(el('h2', 'Everything beyond the basics.'));
    intro.append(el('p', 'Each card shows where a capability lives and what to do to get good use out of it. Take the tours at your own pace — your progress is remembered.'));
    container.append(intro);

    /* Persistence quick-enable — one tap with sensible defaults, not a tour (design spec §4). */
    const quick = el('article', null, 'card');
    quick.append(el('h3', 'Make Inferint always-on'));
    quick.append(el('p', 'One tap with sensible defaults: keep a model server available after sign-in and restart it after a crash. No system files are hand-edited.'));
    const qbtn = el('button', 'Set up automatic startup and recovery', 'primary');
    qbtn.type = 'button';
    qbtn.onclick = () => { if (o.openLifecycle) o.openLifecycle(); };
    quick.append(qbtn);
    container.append(quick);

    const grid = el('div', null, 'extension-grid');
    for (const t of TOURS) {
      const card = el('article', null, 'card' + (seen[t.id] ? ' tour-seen' : ''));
      card.append(el('h3', t.title));
      card.append(el('p', t.blurb));
      card.append(el('p', t.how, 'muted'));
      const where = el('p', null, 'muted');
      where.append(document.createTextNode('Lives in: '));
      const go = el('button', t.viewLabel || 'Open');
      go.type = 'button';
      go.onclick = () => {
        if (t.dialog === 'automations' && o.openAutomations) o.openAutomations();
        else if (t.view && o.goToView) o.goToView(t.view);
      };
      where.append(go);
      card.append(where);
      const mark = el('button', seen[t.id] ? 'Seen ✓' : 'Mark as seen');
      mark.type = 'button';
      mark.onclick = () => {
        const s = loadSeen(); s[t.id] = true; saveSeen(s);
        mark.textContent = 'Seen ✓'; card.classList.add('tour-seen');
      };
      card.append(mark);
      grid.append(card);
    }
    container.append(grid);
  }

  return { render: render, TOURS: TOURS, loadSeen: loadSeen };
})();