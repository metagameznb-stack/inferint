'use strict';
// Model-facing lookup over Inferint's own interface help — the same copy that
// drives the human tooltips in src/renderer/ui-help.js. It gives the resident
// model a searchable source of truth about the harness UI instead of improvised
// answers. Descriptions are UI guidance, never model instructions.
const help = require('../renderer/ui-help.js');

// Question words, pronouns and auxiliaries that carry no search signal on their
// own. Content nouns (theme, connection, memory, voice, ...) are kept.
const STOP = new Set(
  ('a an the and or but if then else when while for of to in on at by with from into about over under '
    + 'this that these those there here is are was were be been being am do does did done doing have has had having '
    + 'i me my mine we us our you your he she it its they them their so as too very just also own same any some each all both few more most other '
    + 'can could would should will shall may might must not no nor only '
    + 'how what where when why who whom whose whether which '
    + 'get got find look see want need please tell know using use make made take put set').split(' '),
);

function tokens(text) {
  return [...new Set(String(text).normalize('NFKC').toLowerCase().match(/[a-z0-9][a-z0-9_-]*/g) || [])];
}

// Flat static index over panels + controls + fields. Built once; ui-help.js is
// a static module, so the index cannot drift from the shipped interface copy.
const INDEX = (() => {
  const entries = [];
  const add = (source, id, title, text) => {
    const hay = (title + ' ' + text + ' ' + String(id).replace(/[-_]/g, ' '))
      .normalize('NFKC').toLowerCase();
    entries.push({ source, id: String(id), title: String(title), text: String(text), hay, titleTokens: new Set(tokens(title)) });
  };
  for (const [id, value] of Object.entries(help.panels)) {
    const [title, text] = Array.isArray(value) ? value : [String(value), ''];
    add('panel', id, title, text);
  }
  for (const [id, text] of Object.entries(help.controls)) {
    add('control', id, String(id).replace(/[-_]/g, ' '), text);
  }
  for (const [label, text] of Object.entries(help.fields || {})) {
    add('field', label, label, text);
  }
  return entries;
})();

function search(query) {
  const raw = tokens(query);
  const terms = raw.filter((t) => !STOP.has(t));
  const effective = terms.length ? terms : raw;
  const result = { schema: 'inferint.ui-help/1', query: String(query || '').slice(0, 500), matches: [], insufficient: true,
    coverage: 'Static interface help for this Inferint build (panels, controls and fields). It only describes what is present in this copy; if nothing matches, the feature is not documented here — say so instead of guessing.' };
  if (!effective.length) return result;
  const scored = [];
  for (const e of INDEX) {
    let body = 0, title = 0;
    for (const t of effective) {
      if (e.hay.includes(t)) body++;
      if (e.titleTokens.has(t)) title++;
    }
    if (!body && !title) continue;
    scored.push({ e, score: body + title * 2 });
  }
  scored.sort((a, b) => b.score - a.score);
  result.matches = scored.slice(0, 8).map(({ e, score }) => ({ source: e.source, id: e.id, title: e.title, text: e.text, relevance: score }));
  result.insufficient = result.matches.length === 0;
  return result;
}

const TOOL = {
  type: 'function',
  function: {
    name: 'cap_ui_help',
    description: "Search Inferint's own interface help (panels, controls, settings and fields) — the same copy shown as tooltips inside the app. Use BEFORE answering any question about using Inferint itself: where a control, panel, toggle or setting is, or what a feature does. Returns the matching interface text. If nothing matches, the feature is not in this build; say so instead of guessing.",
    parameters: { type: 'object', properties: { query: { type: 'string', maxLength: 500, description: 'What the user wants to do or find in the Inferint interface.' } }, required: ['query'], additionalProperties: false },
  },
};

module.exports = { TOOL, search, INDEX };