'use strict';
// Theme controller: system / light / dark / chameleon modes.
// - system and chameleon follow the OS (prefers-color-scheme) for the base.
// - chameleon additionally pulls the wallpaper's dominant hue from the main
//   process and applies it as inline token overrides (accents + subtle
//   surface tint). Semantic warn/error colors and text are never overridden.
(function () {
  const MODES = ['system', 'light', 'dark', 'chameleon'];
  const appliedVars = [];
  let mode = 'system';
  let call = null;

  const mql = window.matchMedia('(prefers-color-scheme: light)');
  function systemBase() { return mql.matches ? 'light' : 'dark'; }
  function resolveBase() {
    if (mode === 'light') return 'light';
    if (mode === 'dark') return 'dark';
    return systemBase();
  }
  function applyBase() {
    document.documentElement.dataset.theme = resolveBase();
  }
  function clearChameleon() {
    const style = document.documentElement.style;
    for (const name of appliedVars) style.removeProperty(name);
    appliedVars.length = 0;
  }
  async function applyChameleon() {
    if (!call) return;
    const base = resolveBase();
    let result = null;
    try {
      result = await call('theme-chameleon', { base });
    } catch {
      return; // keep the base theme; chameleon is decorative
    }
    if (mode !== 'chameleon' || resolveBase() !== base) return;
    clearChameleon();
    if (!result || result.available === false) return;
    const style = document.documentElement.style;
    for (const [name, value] of Object.entries(result.overrides || {})) {
      style.setProperty(name, value);
      appliedVars.push(name);
    }
  }
  async function setMode(next, options = {}) {
    const persist = options.persist !== false;
    mode = MODES.includes(next) ? next : 'system';
    applyBase();
    if (mode === 'chameleon') await applyChameleon();
    else clearChameleon();
    if (persist && call) {
      try { await call('ui-prefs-set', { theme: mode }); } catch { /* stay usable */ }
    }
  }
  const onSystemChange = () => {
    applyBase();
    if (mode === 'chameleon') applyChameleon();
  };
  if (mql.addEventListener) mql.addEventListener('change', onSystemChange);
  else if (mql.addListener) mql.addListener(onSystemChange);

  window.InferintTheme = {
    MODES,
    init(invoker, prefs) {
      call = typeof invoker === 'function' ? invoker : null;
      const saved = prefs && MODES.includes(prefs.theme) ? prefs.theme : 'system';
      return setMode(saved, { persist: false });
    },
    set(next) { return setMode(next); },
    get mode() { return mode; },
    base: resolveBase,
    refreshChameleon() { return applyChameleon(); },
  };
})();