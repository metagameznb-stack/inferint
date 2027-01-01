'use strict';
// Tool/skill discovery shortlist (item 8 + item 10 presentation layer).
// Pins the owner's contract: embeddings handle DISCOVERY and RELEVANCE only;
// exact schemas, permissions and execution stay deterministic and untouched.
// The shortlist may only REMOVE already-approved tools from the offered set,
// degrade to lexical-only when no embedding profile exists, and fail OPEN to
// the full catalog when retrieval is low-confidence. Retrieval never gates
// authority — a hidden tool remains callable through the deterministic path.
const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  createToolShortlist, tokenize, lexical, cosine, toolText, coverage, CORE,
} = require('../src/chat/tool-shortlist.cjs');

const tool = (name, description, props = {}) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties: props, required: [] } },
});

// Deterministic pseudo-embedding: each token bumps fixed buckets, then the
// vector is normalized. Texts sharing tokens get higher cosine — enough to
// exercise the semantic path without a real model.
function fakeEmbedder(dim = 64) {
  const vec = (text) => {
    const v = new Array(dim).fill(0);
    for (const t of tokenize(String(text).toLowerCase())) {
      let h = 0;
      for (let i = 0; i < t.length; i += 1) h = (h * 31 + t.charCodeAt(i)) >>> 0;
      v[h % dim] += 1;
      v[(h * 7 + 3) % dim] += 0.5;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  };
  return {
    async query(text) { return vec(text); },
    async document(text) { return vec(text); },
  };
}

// A catalog larger than k+core so ranking actually engages.
function catalog() {
  return [
    tool('web_search', 'Search the web for current information and pages', { query: { type: 'string' } }),
    tool('web_read', 'Read and extract the contents of a web page', { url: { type: 'string' } }),
    tool('create_file', 'Create a new file on disk with the given contents', { path: { type: 'string' } }),
    tool('ingest_document', 'Read and parse a document file into the workspace', { path: { type: 'string' } }),
    tool('run_scoped_command', 'Run a scoped shell command inside the sandbox', { command: { type: 'string' } }),
    tool('generate_image', 'Generate an image from a text description', { prompt: { type: 'string' } }),
    tool('cap_memory_search', 'Search personal memory for stored facts and preferences', { query: { type: 'string' } }),
    tool('use_skill', 'Read this approved workflow guidance. It grants no tool permissions: deploy a static site', {}),
    tool('use_skill_2', 'Read this approved workflow guidance. It grants no tool permissions: summarize a research paper', {}),
    tool('cap_source_search', 'Search connected data sources such as a vault or csv', { query: { type: 'string' } }),
    tool('cap_tool_search', 'Search the currently approved optional tool catalog', { query: { type: 'string' } }),
    tool('cap_tool_describe', 'Read the current full schema of an approved optional tool', { name: { type: 'string' } }),
    tool('cap_tool_call', 'Invoke one discovered optional tool using its exact contract hash', { name: { type: 'string' } }),
    tool('transcribe_audio', 'Transcribe an audio recording to text', { path: { type: 'string' } }),
    tool('translate_text', 'Translate text between languages', { text: { type: 'string' } }),
    tool('summarize', 'Summarize a long passage of text', { text: { type: 'string' } }),
    tool('send_email', 'Send an email message to a recipient', { to: { type: 'string' } }),
    tool('schedule_task', 'Schedule a recurring task', { cron: { type: 'string' } }),
    tool('read_clipboard', 'Read the current clipboard contents', {}),
    tool('set_wallpaper', 'Set the desktop wallpaper image', { path: { type: 'string' } }),
    tool('list_processes', 'List running processes on the host', {}),
    tool('disk_usage', 'Report disk usage for a path', { path: { type: 'string' } }),
  ];
}

test('tokenize: lowercases, splits, drops stopwords and single chars', () => {
  assert.deepEqual(tokenize('Search The WEB for pages!'), ['search', 'web', 'pages']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
});

test('lexical: overlap coefficient is bounded and length-insensitive', () => {
  assert.equal(lexical('search the web', 'search the web for pages'), 1); // all query tokens present
  assert.equal(lexical('web search', 'completely unrelated topic here'), 0);
  assert.equal(lexical('', 'anything'), 0);
  const v = lexical('create file', 'create_file');
  assert.ok(v >= 0 && v <= 1);
});

test('cosine: identical=1, orthogonal=0, mismatched length=0', () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([1, 0], [1, 0, 0]), 0);
});

test('toolText: retrieves over name + description + parameter names', () => {
  const t = tool('web_search', 'Search the web', { query: { type: 'string' } });
  const text = toolText(t);
  assert.match(text, /web_search/);
  assert.match(text, /Search the web/);
  assert.match(text, /query/);
});

test('small catalog passes through untouched', async () => {
  const s = createToolShortlist({ k: 8, embedder: fakeEmbedder() });
  const small = catalog().slice(0, 5);
  const r = await s.rank('search the web', small);
  assert.equal(r.mode, 'passthrough');
  assert.equal(r.offered.length, small.length);
});

test('core tools are never hidden regardless of score', async () => {
  const s = createToolShortlist({ k: 2, floor: 0.0, embedder: fakeEmbedder() });
  const r = await s.rank('zzz totally unrelated query qqq', catalog());
  const offeredNames = r.offered.map((t) => t.function.name);
  for (const c of ['cap_tool_search', 'cap_tool_describe', 'cap_tool_call']) {
    assert.ok(offeredNames.includes(c), `core tool ${c} must remain offered`);
  }
});

test('lexical mode: no embedder ranks by term overlap', async () => {
  const s = createToolShortlist({ k: 3, floor: 0.0 });
  const r = await s.rank('search the web for pages', catalog());
  assert.equal(r.mode, 'lexical');
  const names = r.offered.map((t) => t.function.name);
  assert.ok(names.includes('web_search') || names.includes('web_read'),
    'web tools should surface for a web query');
});

test('semantic mode: fake embedder lifts the relevant tool', async () => {
  const s = createToolShortlist({ k: 4, floor: 0.0, embedder: fakeEmbedder() });
  const r = await s.rank('search the web for current information', catalog());
  assert.equal(r.mode, 'semantic');
  assert.equal(r.offered[0].function.name, 'web_search');
});

test('expanded-search fallback: below floor offers the FULL catalog', async () => {
  const s = createToolShortlist({ k: 4, floor: 0.9, embedder: fakeEmbedder() });
  const r = await s.rank('nothing here matches at all zzz', catalog());
  assert.equal(r.mode, 'expanded');
  assert.equal(r.offered.length, catalog().length, 'low-confidence retrieval fails open to full catalog');
});

test('embedder errors degrade to lexical-only and never fail the turn', async () => {
  const bad = {
    async query() { throw Error('embedding profile unavailable'); },
    async document() { throw Error('embedding profile unavailable'); },
  };
  const s = createToolShortlist({ k: 3, floor: 0.0, embedder: bad });
  const r = await s.rank('search the web', catalog());
  assert.equal(r.mode, 'lexical');
  assert.ok(r.offered.length >= 3);
});

test('document vectors are cached per schema; a changed schema re-embeds', async () => {
  let docCalls = 0;
  const embedder = {
    async query() { return fakeEmbedder().query('x'); },
    async document(text) { docCalls += 1; return fakeEmbedder().document(text); },
  };
  const s = createToolShortlist({ k: 2, floor: 0.0, embedder });
  const cat = catalog();
  await s.rank('search the web', cat);
  const first = docCalls;
  await s.rank('search the web', cat); // identical catalog -> cache hit
  assert.equal(docCalls, first, 'unchanged schemas reuse cached vectors');
  const changed = cat.map((t) => (t.function.name === 'web_search'
    ? tool('web_search', 'A totally different description now', {}) : t));
  await s.rank('search the web', changed);
  assert.ok(docCalls > first, 'a changed schema is re-embedded');
});

test('offered preserves the original catalog order (membership, not ordering)', async () => {
  const s = createToolShortlist({ k: 4, floor: 0.0, embedder: fakeEmbedder() });
  const cat = catalog();
  const r = await s.rank('search the web for pages', cat);
  const idx = r.offered.map((t) => cat.findIndex((c) => c.function.name === t.function.name));
  assert.deepEqual(idx, idx.slice().sort((a, b) => a - b), 'kept tools keep catalog order');
});

test('recall@k: labeled queries surface their tool in the top-k', async () => {
  const s = createToolShortlist({ k: 8, floor: 0.0, embedder: fakeEmbedder() });
  const cat = catalog();
  const cases = [
    ['find information on the internet about a topic', 'web_search'],
    ['read the contents of this webpage', 'web_read'],
    ['write a new file to disk', 'create_file'],
    ['turn an audio recording into text', 'transcribe_audio'],
    ['email a message to someone', 'send_email'],
  ];
  let hits = 0;
  for (const [query, expected] of cases) {
    const r = await s.rank(query, cat);
    const names = r.offered.map((t) => t.function.name);
    if (names.includes(expected)) hits += 1;
    else assert.fail(`recall miss: "${query}" should offer ${expected}, got ${names.join(',')}`);
  }
  assert.equal(hits, cases.length);
});

test('skills are retrieved by their description purpose', async () => {
  const s = createToolShortlist({ k: 3, floor: 0.0, embedder: fakeEmbedder() });
  const cat = catalog();
  const r = await s.rank('deploy a static site', cat);
  const names = r.offered.map((t) => t.function.name);
  assert.ok(names.includes('use_skill'), 'the deploy skill should surface for a deploy query');
});

test('determinism: identical input yields identical output across runs', async () => {
  const run = async () => {
    const s = createToolShortlist({ k: 5, floor: 0.0, embedder: fakeEmbedder() });
    const r = await s.rank('search the web and read pages', catalog());
    return r.offered.map((t) => t.function.name).join('|');
  };
  assert.equal(await run(), await run());
});

test('CORE exposes the discovery trio so hidden tools stay findable', () => {
  for (const c of ['cap_tool_search', 'cap_tool_describe', 'cap_tool_call']) {
    assert.ok(CORE.has(c));
  }
});

// --- Requirement A: comprehensive catalog + never-miss safety chain ---

test('coverage: offered is always a subset of the catalog (never invents a tool)', async () => {
  const s = createToolShortlist({ k: 4, floor: 0.0, embedder: fakeEmbedder() });
  const cat = catalog();
  const r = await s.rank('search the web for pages', cat);
  const cov = coverage(r.offered, cat);
  assert.equal(cov.complete, true);
  assert.deepEqual(cov.invented, [], 'shortlist must never introduce an absent tool');
});

test('coverage: the ranker scores the ENTIRE catalog (nothing outside retrieval)', async () => {
  const s = createToolShortlist({ k: 4, floor: 0.0, embedder: fakeEmbedder() });
  const cat = catalog();
  const r = await s.rank('search the web', cat);
  const scored = new Set(r.scores.map((x) => x.name));
  for (const t of cat) {
    assert.ok(scored.has(t.function.name), `${t.function.name} must be a retrieval candidate`);
  }
});

test('never-miss: a hidden tool stays in the authoritative catalog and discoverable', async () => {
  // The shortlist only curates the OFFERED set. The authoritative list (what
  // chatTool validates against) and the discovery trio are separate guarantees:
  // hidden tools remain callable and findable. Here we pin the module-level
  // half of that chain — core discovery tools are never hidden.
  const s = createToolShortlist({ k: 2, floor: 0.0, embedder: fakeEmbedder() });
  const r = await s.rank('deploy a static site to production', catalog());
  const names = r.offered.map((t) => t.function.name);
  assert.ok(names.includes('cap_tool_search'), 'discovery stays available to find hidden tools');
  const cov = coverage(r.offered, catalog());
  assert.equal(cov.complete, true);
});

test('never-miss: an ambiguous query fails open to the full catalog', async () => {
  const s = createToolShortlist({ k: 4, floor: 0.5, embedder: fakeEmbedder() });
  const cat = catalog();
  const r = await s.rank('qwertyuiop zxcvbnm florb', cat);
  assert.equal(r.mode, 'expanded');
  assert.equal(r.offered.length, cat.length, 'low confidence must not hide tools');
});

test('adaptive k: never offers fewer than the fixed-k floor; coverage holds', async () => {
  const cat = catalog();
  const emb = fakeEmbedder();
  const fixed = createToolShortlist({ k: 4, embedder: emb, adaptive: false });
  const adaptive = createToolShortlist({ k: 4, embedder: emb, adaptive: true, beta: 0.5 });
  const q = 'research a topic across the web and my sources, read pages, ingest documents, generate an image, save a file, remember facts, transcribe audio, and send an email';
  const f = await fixed.rank(q, cat);
  const a = await adaptive.rank(q, cat);
  // Adaptive only ever ADDS to the offered set relative to the fixed-k floor.
  assert.ok(a.offered.length >= f.offered.length,
    `adaptive offered ${a.offered.length} < fixed ${f.offered.length}`);
  // The never-invent coverage contract holds under adaptive too.
  const cov = coverage(a.offered, cat);
  assert.equal(cov.complete, true);
  assert.deepEqual(cov.invented, []);
});

test('adaptive k: expands the offered set for a broad query (relative-to-best cutoff)', async () => {
  const cat = catalog();
  const emb = fakeEmbedder();
  // floor 0.0 disables fail-open so we measure the k expansion itself.
  const fixed = createToolShortlist({ k: 4, floor: 0.0, embedder: emb, adaptive: false });
  const adaptive = createToolShortlist({ k: 4, floor: 0.0, embedder: emb, adaptive: true, beta: 0.5 });
  const broad = 'search read write run schedule send summarize translate transcribe generate capture list report disk image file document memory source skill command web page';
  const f = await fixed.rank(broad, cat);
  const a = await adaptive.rank(broad, cat);
  assert.ok(a.offered.length > f.offered.length,
    `broad query should expand under adaptive k: fixed=${f.offered.length} adaptive=${a.offered.length}`);
  // A focused query stays lean: adaptive does not blow past the catalog.
  const focus = await adaptive.rank('transcribe this audio recording to text', cat);
  assert.ok(focus.offered.length <= cat.length);
});
