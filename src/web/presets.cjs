'use strict';
// Built-in research presets (master doc item 13, step 2). Presets are DATA,
// never a new engine: each materializes into the exact argument shape the
// existing research job engine consumes ({query, sites, freshness, pages}),
// so every preset runs through the one authority with its budgets, checkpoints
// and handoffs. Sources found by a preset remain untrusted data — the guidance
// says so, matching the item-10 rule.
//
// Each preset documents which product loop it feeds:
//   model-research   -> item 3 (best-fit models currency loop)
//   skills-to-learn  -> item 10 (native skills & safe derivation)
//   hardware-upgrade -> item 1 (auto-detection / upgrade paths)

const PRESETS = Object.freeze({
  'model-research': Object.freeze({
    id: 'model-research',
    label: 'Find me better models',
    description: 'Survey current local-runnable models for a capability and hardware target; ranked, cited shortlist.',
    feeds: 'item 3 (model currency loop)',
    query: (topic) => 'best locally-runnable ' + topic + ' models comparison benchmarks release',
    sites: ['huggingface.co', 'github.com'],
    freshness: 'month',
    pages: 10,
    guidance: 'Open and read each candidate model card / repo before ranking. Cite the pages actually opened. Report license, quantization, memory fit and benchmark claims with their source; anything unmeasured stays unknown, never estimated silently.',
  }),
  'skills-to-learn': Object.freeze({
    id: 'skills-to-learn',
    label: 'Find new skills I should learn',
    description: 'Survey current agent skills, workflows and tooling for a domain; cited shortlist feeding safe derivation.',
    feeds: 'item 10 (native skills & safe derivation)',
    query: (topic) => 'new agent skills workflows tooling for ' + topic + ' 2026',
    sites: ['github.com'],
    freshness: 'month',
    pages: 8,
    guidance: 'Prefer primary repositories and docs over listicles. Cite the pages actually opened. Derived skills must go through the derivation review gate; a preset changes nothing by itself.',
  }),
  'hardware-upgrade': Object.freeze({
    id: 'hardware-upgrade',
    label: 'What hardware should I upgrade to next',
    description: 'Survey upgrade paths for a stated hardware target; cited options with prices and compatibility notes.',
    feeds: 'item 1 (auto-detection / hardware fit)',
    query: (topic) => topic + ' upgrade options compatibility performance price',
    sites: [],
    freshness: 'year',
    pages: 8,
    guidance: 'State the measured target before searching. Cite the pages actually opened for every price and compatibility claim; prices move, so carry each claim with its source and date. Recommendations are advisory only.',
  }),
});

const HOST = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

function preset(id) {
  const row = PRESETS[id];
  if (!row) throw Error('Unknown research preset: ' + String(id));
  return row;
}

function list() {
  return Object.values(PRESETS).map(({ id, label, description, feeds }) => ({ id, label, description, feeds }));
}

// Pure: materializes engine args. Never fetches, never executes — the one
// research authority does the work, with its own budgets and honesty rules.
function materialize(id, { topic } = {}) {
  const row = preset(id);
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 300)
    throw Error('Preset research needs a topic under 300 characters');
  const query = row.query(topic.trim());
  if (query.length > 2000) throw Error('Preset query too long');
  if (row.sites.some((s) => !HOST.test(s)) || row.sites.length > 5)
    throw Error('Preset carries invalid site hostnames');
  if (!['day', 'week', 'month', 'year'].includes(row.freshness)) throw Error('Preset carries an invalid freshness');
  if (!Number.isSafeInteger(row.pages) || row.pages < 1 || row.pages > 30) throw Error('Preset carries an invalid page budget');
  return { query, sites: row.sites, freshness: row.freshness, pages: row.pages, preset: row.id, guidance: row.guidance };
}

module.exports = { PRESETS, preset, list, materialize };