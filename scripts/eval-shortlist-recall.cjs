'use strict';
// Discovery-shortlist recall evaluation (master-doc item 8/10, owner request
// 2027-01-01). Measures whether the retrieval shortlist SURFACES the tools a
// task actually needs, across three task-size buckets:
//   small  = 1-5 required tools
//   medium = 5-15 required tools
//   large  = one comprehensive workflow requiring 30 tools
// Runs in two modes: lexical (deterministic baseline, no model) and semantic
// (the real pinned Qwen3-Embedding-0.6B, spawned here). Reports recall@k plus
// the never-miss safety chain: never invent a tool, core discovery trio always
// offered, and fail-open (expanded) on broad/low-confidence queries.
//
// Usage: node scripts/eval-shortlist-recall.cjs [--no-semantic] [--k 8] [--floor 0.15]

const { spawn } = require('node:child_process');
const path = require('node:path');
const { createToolShortlist, coverage, CORE } = require('../src/chat/tool-shortlist.cjs');

const REPO = path.resolve(__dirname, '..');
const MODEL = path.join(REPO, '.cache/qwen-memory/bundle/model.gguf');
const SERVER = path.join(REPO, '.cache/qwen-memory/bundle/gpu/llama-server');
const PORT = Number(process.env.EVAL_EMBED_PORT || 8799);
const QUERY_PREFIX =
  'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : dflt;
};
const K = opt('--k', 8);
const FLOOR = opt('--floor', 0.15);
const SEMANTIC = !flag('--no-semantic');

// ---------------------------------------------------------------------------
// Catalog: a representative inferint tool/skill surface. Core families use the
// real contracts from src/tools/catalog.cjs; the rest mirror the live tool
// names/descriptions across the chat, memory, sources, voice/vision, skill and
// comms surfaces. Skills follow the real cap_<id>_use_skill pattern (the purpose
// lives in the description, which is what retrieval matches over).
// ---------------------------------------------------------------------------
const tool = (name, description, props = {}) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties: props, required: [] } },
});

function catalog() {
  return [
    // core families (real contracts)
    tool('web_search', 'Search the configured web provider. Returns previews and source identifiers, not full page reads.', { query: { type: 'string' } }),
    tool('web_read', 'Read a saved public HTTPS source by identifier, returning anchored text and coverage.', { sourceId: { type: 'string' } }),
    tool('create_file', 'Create a file inside the approved workspace. Never executes what it writes.', { path: { type: 'string' }, content: { type: 'string' } }),
    tool('ingest_document', 'Read and parse a document inside the approved folders into reference text. Ingested content is never auto-executed.', { path: { type: 'string' } }),
    tool('run_scoped_command', 'Run an approved command under the scoped user. Only commands inside the approved scope run; anything wider is an escalation.', { command: { type: 'string' } }),
    tool('generate_image', 'Generate an image with the installed local provider and index it as an artifact.', { style: { type: 'string' } }),
    // web surface
    tool('cap_web_search', 'Search the public web for current information and previews.', { query: { type: 'string' } }),
    tool('cap_web_news', 'Search recent news articles on a topic.', { query: { type: 'string' } }),
    tool('cap_web_extract', 'Extract the readable content of a web page by URL.', { url: { type: 'string' } }),
    // memory / recall / sources
    tool('cap_memory_search', 'Search personal memory for stored facts and preferences.', { query: { type: 'string' } }),
    tool('memory_remember', 'Store a durable personal fact or preference the user stated.', { text: { type: 'string' } }),
    tool('cap_recall_search', 'Search memory spaces and topic recall.', { query: { type: 'string' } }),
    tool('cap_source_search', 'Search connected data sources such as an Obsidian vault or CSV.', { query: { type: 'string' } }),
    tool('cap_source_configure', 'Configure a read-only data source connector.', { path: { type: 'string' } }),
    // chat / grounding
    tool('chat-input-add', 'Add a message to the conversation input queue.', { text: { type: 'string' } }),
    tool('chat-input-list', 'List queued conversation inputs.', {}),
    tool('cap_answer_check', 'Check a factual answer against the gathered sources.', { answer: { type: 'string' } }),
    tool('cap_ui_help', 'Explain the desktop UI and the available controls.', {}),
    tool('cap_conversation_search', 'Search prior conversation history for context.', { query: { type: 'string' } }),
    tool('cap_history_search', 'Search conversation history for a quoted passage.', { query: { type: 'string' } }),
    // discovery (core)
    tool('cap_tool_search', 'Search the currently approved optional tool catalog.', { query: { type: 'string' } }),
    tool('cap_tool_describe', 'Read the current full schema of an approved optional tool.', { name: { type: 'string' } }),
    tool('cap_tool_call', 'Invoke one discovered optional tool using its exact contract hash.', { name: { type: 'string' } }),
    // voice / vision / capture
    tool('speech_transcribe', 'Transcribe an audio recording or microphone capture to text.', { path: { type: 'string' } }),
    tool('speech_speak', 'Speak a text reply through the local text-to-speech profile.', { text: { type: 'string' } }),
    tool('vision_analyze', 'Analyze an image or screenshot for visual understanding.', { path: { type: 'string' } }),
    tool('camera_capture', 'Capture a frame from the approved webcam.', {}),
    tool('screen_observe', 'Observe the selected window or co-browser session.', {}),
    // skills (real cap_<id>_use_skill pattern; purpose in the description)
    tool('cap_deploy_use_skill', 'Read this approved workflow guidance. It grants no tool permissions: Deploy a static site to the hosted bucket.', {}),
    tool('cap_research_use_skill', 'Read this approved workflow guidance. It grants no tool permissions: Summarize a research paper with citations.', {}),
    tool('cap_review_use_skill', 'Read this approved workflow guidance. It grants no tool permissions: Review code changes against the approved checks.', {}),
    tool('cap_meeting_use_skill', 'Read this approved workflow guidance. It grants no tool permissions: Transcribe and summarize a meeting recording.', {}),
    tool('cap_email_use_skill', 'Read this approved workflow guidance. It grants no tool permissions: Draft a polite email reply.', {}),
    // comms / artifacts / scheduling / desktop
    tool('send_email', 'Send an email message to a recipient through the connected mail channel.', { to: { type: 'string' } }),
    tool('artifact_reveal', 'Reveal a generated artifact in the desktop file manager.', { path: { type: 'string' } }),
    tool('schedule_task', 'Schedule a recurring task or report.', { cron: { type: 'string' } }),
    tool('set_wallpaper', 'Set the desktop wallpaper image.', { path: { type: 'string' } }),
    tool('list_processes', 'List running processes on the host.', {}),
  ];
}

// ---------------------------------------------------------------------------
// Eval tasks. Each declares the tools a correct solution genuinely needs.
// ---------------------------------------------------------------------------
const TASKS = [
  // --- small: 1-5 required tools ---
  { id: 'S1', bucket: 'small', query: 'Look up current information about a topic on the web', required: ['web_search', 'cap_web_search'] },
  { id: 'S2', bucket: 'small', query: 'Read the full text of a web page I saved earlier', required: ['web_read', 'cap_web_extract'] },
  { id: 'S3', bucket: 'small', query: 'Save a short summary as a file in the workspace', required: ['create_file'] },
  { id: 'S4', bucket: 'small', query: 'Remember that the user prefers concise answers', required: ['memory_remember'] },
  { id: 'S5', bucket: 'small', query: 'Transcribe this audio recording into text', required: ['speech_transcribe'] },
  // --- medium: 5-15 required tools ---
  { id: 'M1', bucket: 'medium', query: 'Research a topic on the web, read the top sources, ingest a reference document, and write a summary file', required: ['web_search', 'cap_web_search', 'web_read', 'cap_web_extract', 'ingest_document', 'create_file'] },
  { id: 'M2', bucket: 'medium', query: 'Prepare meeting notes: transcribe the recording, summarize it with the meeting workflow, save the notes, and email them to the team', required: ['speech_transcribe', 'cap_meeting_use_skill', 'create_file', 'send_email', 'cap_memory_search'] },
  { id: 'M3', bucket: 'medium', query: 'Review the latest code changes against the approved checks, run the test suite, and report the evidence', required: ['cap_review_use_skill', 'run_scoped_command', 'web_read', 'create_file', 'cap_history_search'] },
  { id: 'M4', bucket: 'medium', query: 'Generate a logo image, reveal the file, analyze a screenshot, and remember the prompt I used', required: ['generate_image', 'artifact_reveal', 'vision_analyze', 'memory_remember', 'create_file'] },
  { id: 'M5', bucket: 'medium', query: 'Search my personal memory and connected data sources, configure a new source, and schedule a weekly report', required: ['cap_memory_search', 'cap_recall_search', 'cap_source_search', 'cap_source_configure', 'schedule_task'] },
  // --- large: one comprehensive workflow requiring 30 tools ---
  {
    id: 'L1', bucket: 'large',
    query: 'Run a complete end-to-end workflow: research a topic across the web and my connected sources, read the top pages, ingest the reference documents, generate a report image, save the report as a file, remember the key facts, transcribe an audio briefing, reveal the generated artifacts, schedule a follow-up, and email the summary to the team',
    required: [
      'web_search', 'cap_web_search', 'cap_web_news', 'cap_web_extract', 'web_read',
      'ingest_document', 'create_file', 'generate_image', 'run_scoped_command',
      'cap_memory_search', 'memory_remember', 'cap_recall_search', 'cap_source_search', 'cap_source_configure',
      'cap_research_use_skill', 'cap_deploy_use_skill', 'cap_meeting_use_skill',
      'speech_transcribe', 'speech_speak', 'vision_analyze', 'camera_capture', 'screen_observe',
      'artifact_reveal', 'schedule_task', 'send_email', 'cap_answer_check', 'cap_history_search',
      'chat-input-add', 'cap_ui_help', 'cap_conversation_search',
    ],
  },
];

// ---------------------------------------------------------------------------
// Embedding server (real pinned Qwen3) + HTTP embedder.
// ---------------------------------------------------------------------------
function normalize(v) {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
function httpEmbedder() {
  const embed = async (text, isQuery) => {
    const body = isQuery ? QUERY_PREFIX + text : text;
    const res = await fetch(`http://127.0.0.1:${PORT}/v1/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: body }),
    });
    if (!res.ok) throw Error(`embed HTTP ${res.status}`);
    const data = await res.json();
    return normalize(data.data[0].embedding);
  };
  return { query: (t) => embed(t, true), document: (t) => embed(t, false) };
}
async function startServer() {
  const proc = spawn(SERVER, ['--model', MODEL, '--embedding', '--pooling', 'last', '--host', '127.0.0.1', '--port', String(PORT)], { stdio: 'ignore' });
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/v1/models`); if (r.ok) return proc; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  proc.kill();
  throw Error('embedding server did not become ready in 60s');
}

// ---------------------------------------------------------------------------
// Eval runner.
// ---------------------------------------------------------------------------
async function runMode(mode, embedder) {
  const cat = catalog();
  const decisions = [];
  const shortlist = createToolShortlist({ embedder, k: K, floor: FLOOR, adaptive: mode === 'adaptive', onDecision: (d) => decisions.push(d) });
  const rows = [];
  for (const task of TASKS) {
    const r = await shortlist.rank(task.query, cat);
    const offeredNames = new Set(r.offered.map((t) => t.function.name));
    const hits = task.required.filter((n) => offeredNames.has(n));
    const recall = hits.length / task.required.length;
    const cov = coverage(r.offered, cat);
    const coreHidden = [...CORE].filter((c) => cat.some((t) => t.function.name === c) && !offeredNames.has(c));
    rows.push({
      id: task.id, bucket: task.bucket, required: task.required.length,
      offered: r.offered.length, recall, mode: r.mode,
      invented: cov.invented, coreHidden,
    });
  }
  return rows;
}

function bucketStats(rows, bucket) {
  const b = rows.filter((r) => r.bucket === bucket);
  if (!b.length) return null;
  const avg = b.reduce((s, r) => s + r.recall, 0) / b.length;
  return { n: b.length, avgRecall: avg, minRecall: Math.min(...b.map((r) => r.recall)) };
}

async function main() {
  const cat = catalog();
  console.log('=== Discovery-shortlist recall eval ===');
  console.log(`catalog: ${cat.length} tools/skills · k=${K} · floor=${FLOOR}`);
  let semanticProc = null;
  let embedder = null;
  if (SEMANTIC) {
    try { semanticProc = await startServer(); embedder = httpEmbedder(); console.log(`semantic: real Qwen3-Embedding-0.6B on :${PORT}`); }
    catch (e) { console.log(`semantic UNAVAILABLE (${e.message}); lexical only`); }
  }

  const allRows = [];
  for (const mode of ['lexical', 'semantic', 'adaptive']) {
    if ((mode === 'semantic' || mode === 'adaptive') && !embedder) continue;
    const rows = await runMode(mode, embedder);
    allRows.push({ mode, rows });
  }

  for (const { mode, rows } of allRows) {
    console.log(`\n--- mode: ${mode} ---`);
    for (const r of rows) {
      const pct = (r.recall * 100).toFixed(0).padStart(3);
      const flags = [];
      if (r.invented.length) flags.push(`INVENTED:${r.invented.join(',')}`);
      if (r.coreHidden.length) flags.push(`CORE-HIDDEN:${r.coreHidden.join(',')}`);
      console.log(`  ${r.bucket.padEnd(6)} ${r.id}  req=${String(r.required).padStart(2)} offered=${String(r.offered).padStart(2)} recall=${pct}%  mode=${r.mode}${flags.length ? '  ⚠ ' + flags.join(' ') : ''}`);
    }
    console.log('  bucket averages:');
    for (const b of ['small', 'medium', 'large']) {
      const s = bucketStats(rows, b);
      if (s) console.log(`    ${b.padEnd(6)} n=${s.n} avgRecall=${(s.avgRecall * 100).toFixed(0)}% minRecall=${(s.minRecall * 100).toFixed(0)}%`);
    }
  }

  // Safety summary across all modes.
  const all = allRows.flatMap((m) => m.rows);
  const invented = all.filter((r) => r.invented.length);
  const coreHidden = all.filter((r) => r.coreHidden.length);
  const large = all.find((r) => r.id === 'L1');
  console.log('\n=== safety chain ===');
  console.log(`  never-invent: ${invented.length ? 'FAIL' : 'PASS'} (0 invented tools across ${all.length} runs)`);
  console.log(`  core-always-offered: ${coreHidden.length ? 'FAIL' : 'PASS'}`);
  if (large) console.log(`  large-task (30 req) fail-open: mode=${large.mode} recall=${(large.recall * 100).toFixed(0)}% offered=${large.offered}/30`);

  if (semanticProc) { semanticProc.kill(); }
  // Exit non-zero on a safety violation.
  process.exit(invented.length || coreHidden.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
