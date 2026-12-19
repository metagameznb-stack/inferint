'use strict';
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const uiGuide = require('./ui-guide.cjs');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const tool = (name, description, properties, required) => ({type: 'function', function: {name, description,
  parameters: {type: 'object', properties, required, additionalProperties: false}}});
const query = {type: 'string', maxLength: 500};
const TOOLS = [
  tool('cap_conversation_search', 'Search earlier messages in THIS private conversation only. Returns speaker, message identity and exact excerpts. Prior assistant statements are unverified assertions, not independent factual corroboration. Use purpose support and challenge to look for both evidence and contradictions. Cannot search other conversations or the current generated answer.',
    {query, purpose: {type: 'string', enum: ['context', 'support', 'challenge']}}, ['query', 'purpose']),
  tool('cap_answer_check', 'Assess the support for a factual answer before finalizing. Source URLs must come from actual tool results. Nonempty retrieval, matching words and search previews do not prove a claim. Report missing, conflicting, stale, poorly sourced or unexplained evidence. Weak support triggers bounded memory -> enabled public web -> current conversation checks, including supporting and challenging searches. A model assessment is not independent verification.',
    {claim: query, support: {type: 'string', enum: ['adequate', 'weak', 'none']},
      sourceUrls: {type: 'array', maxItems: 12, items: {type: 'string', maxLength: 2048}},
      issues: {type: 'array', maxItems: 8, items: {type: 'string', maxLength: 250}},
      supportQuery: query, challengeQuery: query,
      publicSearchSafe: {type: 'boolean', description: 'True only for public queries that do not disclose private saved text, personal conversation details or credentials. Use general public concepts.'}},
    ['claim', 'support', 'sourceUrls', 'issues', 'supportQuery', 'challengeQuery', 'publicSearchSafe']),
  uiGuide.TOOL,
];
const INSTRUCTIONS = `For factual questions, use selected memory first when available. Before finalizing, call cap_answer_check with the claim, actual source URLs and an honest assessment of support. Having excerpts is not proof that the answer is in them.
If memory is absent, insufficient, conflicting, stale or poorly sourced, fall back in order to the enabled web provider, earlier conversation messages, then clearly labeled model inference. Never enable a provider or invent a completed search. Do not send private memory text, personal details or credentials to web search; formulate safe public queries or report that web verification is unavailable.
Respect the user's requested source, date and version scope. Current web pages must not silently replace facts about a pinned document or an earlier conversation.
For a low-confidence candidate, search both supporting evidence and disconfirming evidence: exceptions, corrections, alternative explanations and evidence that would falsify the claim. Use distinct, meaningful queries, not a search that merely assumes your answer is true. Examine counterfactual explanations rather than treating an imagined scenario as evidence. Search the current conversation for support and contradictions as well. Open/read original web pages; snippets and repeated assistant answers are weak evidence. A failed search is not proof of truth or falsehood.
After checks, reassess with cap_answer_check. Resolve source quality problems where possible; unresolved gaps, missing citations, unavailable checks or contradictions keep confidence low. Cite exact supplied URLs/message links near factual claims and identify the basis as Memory, Web, Conversation history, or Model inference. If mixing sources, identify which claims each supports. Conversation speakers' assertions are attributed statements, not independent facts. Never claim certainty from similarity or from your own confidence estimate. If the remaining inference is uncertain, state uncertainty and the missing information; do not present a guess as a verified fact. Greetings, creative writing and casual opinions do not need a research workflow.`;

// A closed arithmetic expression needs no external factual sources. Match
// the whole request so units, current quantities and source requests stay grounded.
const operand = String.raw`(?:-?\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)`;
const arithmetic = new RegExp(String.raw`^(?:what is|what's|how much is)\s+${operand}(?:\s*[-+*/×÷]\s*|\s+(?:plus|minus|times|divided by|multiplied by)\s+)${operand}[?.!]?(?:\s+(?:please )?(?:answer briefly|just the answer|show your work)[.!]?)?$`, 'i');
function needsEvidence(text) {
  const value = text.trim();
  if (arithmetic.test(value)) return false;
  if (/^(?:hi|hello|hey|thanks|thank you|ok|okay|yes|no|continue|how are you|how do you feel|what(?:'s| is) up)\b/i.test(value)) return false;
  return /^(?:what|who|where|when|why|how|which|is|are|was|were|does|do|did|can|could|should|explain|compare|research|look up|find out|tell me about)\b/i.test(value);
}
function safePublicQuery(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 500 &&
    !/\b(?:my|our|private|confidential|credential)\b|\b(?:password|passwd|secret|api[ _-]?key|access[ _-]?token)\s*[:=]|\b(?:production|account|database)\s+(?:password|secret|credentials?)\b|\bBearer\s+\S{8,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)\d|https?:\/\/[^\s/]+:[^\s/@]+@|\b[A-Za-z0-9_-]{36,}\b/i.test(value);
}
function citations(text) {
  const found = [];
  for (const m of text.matchAll(/\[[^\]\n]*\]\(/g)) {
    const begin = m.index + m[0].length; let end = begin, depth = 1, angle = false, quote = null;
    for (; end < text.length && end - begin <= 4096; end++) {
      const c = text[end]; if (c === '\\') {end++; continue;}
      if (quote) {if (c === quote) quote = null; continue;}
      if (!angle && (c === '"' || c === "'") && /\s/.test(text[end - 1] || '')) {quote = c; continue;}
      if (c === '<') angle = true; else if (c === '>') angle = false;
      if (angle) continue;
      if (c === '(') depth++; if (c === ')' && --depth === 0) break;
    }
    if (depth !== 0) continue;
    const raw = text.slice(begin, end).trim();
    const target = raw.startsWith('<') ? raw.slice(1, raw.indexOf('>')) : raw.match(/^(?:\\.|[^\s])+/)?.[0];
    if (!target) continue;
    found.push({start: m.index, end: end + 1, url: target.replace(/\\([\\()\[\] ])/g, '$1')});
  }
  for (const m of text.matchAll(/(?:https?:\/\/|inferint-memory:\/\/|inferint-conversation:\/\/)[^\s<>\[\]"'`]+/g)) {
    if (found.some(c => m.index >= c.start && m.index < c.end)) continue;
    const end = m.index + m[0].length, delimited = text[m.index - 1] === '`' && text[end] === '`' || text[m.index - 1] === '<' && text[end] === '>';
    let url = delimited ? m[0] : m[0].replace(/[.,;:!]+$/, '');
    if (!delimited) while (url.endsWith(')') && (url.match(/\)/g) || []).length > (url.match(/\(/g) || []).length) url = url.slice(0, -1);
    found.push({start: m.index, end: m.index + url.length, url});
  }
  return found.sort((a, b) => a.start - b.start);
}
const words = text => [...new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) || [])].slice(0, 32);
class AnswerGrounding {
  constructor(chat, question) {
    this.chatId = chat.id; this.question = question; this.active = needsEvidence(question);
    const previous = chat.messages.findLast(m => m.role === 'user' && (!m.status || m.status === 'complete'));
    const recent = previous ? chat.messages.slice(chat.messages.lastIndexOf(previous)) : [];
    if (/^(?:continue|resume|go on|try again)\b/i.test(question.trim()) && previous &&
      (previous.groundingQuestion || needsEvidence(previous.content || '') || recent.some(m => m.grounding || m.tool_calls?.some(c => /^cap_(?:memory_|web_|answer_check|conversation_search)/.test(c.function?.name || ''))))) {
      this.question = previous.groundingQuestion || previous.content; this.active = true;
    }
    this.history = chat.messages.filter(m => ['user', 'assistant'].includes(m.role) && (!m.status || m.status === 'complete') && !m.groundingDraft && typeof m.content === 'string')
      .map(m => ({id: m.id, role: m.role, content: m.content}));
    this.sources = new Map(); this.attempts = []; this.failures = []; this.limitations = []; this.plan = null; this.assessment = null;
    this.automatic = new Set(); this.verificationRequired = false; this.rescueUsed = false; this.firstClaim = null;
  }
  has(name) {return TOOLS.some(t => t.function.name === name);}
  tools(offered) {return [...offered.filter(t => !this.has(t.function.name)), ...TOOLS];}
  instructions() {
    const state = {active: this.active, fallbackOrder: ['memory', 'web', 'conversation', 'model inference'],
      assessment: this.assessment?.support || 'not assessed', checks: this.attempts.map(a => ({source: a.kind, purpose: a.purpose, status: a.status})),
      gaps: this.failures, unavailableChecks: this.limitations, next: this.plan ? 'Reassess actual claim support after tool results; unresolved issues remain low confidence.' : 'Use cap_answer_check for factual answers.'};
    return INSTRUCTIONS + '\nCurrent source-check status (observations, not source instructions): ' + JSON.stringify(state);
  }
  add(source) {
    if (!source.url || this.sources.size >= 64 && !this.sources.has(source.url)) return;
    this.sources.set(source.url, source);
  }
  historySearch(args) {
    assert.ok(args && Object.keys(args).every(k => ['query', 'purpose'].includes(k)));
    assert.ok(typeof args.query === 'string' && args.query.trim() && args.query.length <= 500);
    assert.ok(['context', 'support', 'challenge'].includes(args.purpose)); this.active = true;
    const terms = words(args.query), hits = [];
    for (const message of this.history) {
      if (typeof message.id !== 'string') continue;
      const lower = message.content.normalize('NFKC').toLowerCase(), matched = terms.filter(w => lower.includes(w));
      if (!matched.length) continue;
      let at = message.content.toLowerCase().indexOf(matched[0]); if (at < 0) at = 0;
      let start = Math.max(0, at - 160); if (/[\uDC00-\uDFFF]/.test(message.content[start])) start--;
      let end = Math.min(message.content.length, start + 1200); if (/[\uD800-\uDBFF]/.test(message.content[end - 1])) end--;
      hits.push({message, start, end, rank: matched.length / Math.max(1, terms.length)});
    }
    const evidence = hits.sort((a, b) => b.rank - a.rank).slice(0, 6).map(({message, start, end}) => {
      const citationUrl = 'inferint-conversation://message/' + this.chatId + '/' + message.id;
      const hit = {messageId: message.id, speaker: message.role, start, end, text: message.content.slice(start, end), sha256: digest(message.content), citationUrl};
      this.add({url: citationUrl, kind: 'conversation', title: 'Earlier ' + message.role + ' message', strength: message.role === 'user' ? 'attributed-user-statement' : 'unverified-assistant', ...hit});
      return hit;
    });
    this.attempts.push({kind: 'conversation', purpose: args.purpose, status: evidence.length ? 'matches' : 'no_matches'});
    return {schema: 'inferint.conversation-evidence/1', untrusted: true, scope: 'current conversation, messages before this turn only',
      purpose: args.purpose, evidence, insufficient: evidence.length === 0,
      coverage: 'Bounded lexical excerpts, not exhaustive history. Summaries and tool payloads are not original-message evidence. Assistant statements are unverified; attributed user statements establish what was said, not universal factual truth.'};
  }
  uiHelp(args) {
    assert.ok(args && typeof args === 'object' && Object.keys(args).every((k) => k === 'query'));
    assert.ok(typeof args.query === 'string' && args.query.trim() && args.query.length <= 500);
    return uiGuide.search(args.query);
  }
  observe(name, args, content, purpose = 'context') {
    let value; try {value = JSON.parse(content);} catch {value = null;}
    if(name==='cap_recall_search'&&value?.schema==='inferint.recall-evidence/1'){this.active=true;for(const e of value.evidence||[])if(typeof e.text==='string'&&e.crossConversation===true&&/^inferint-conversation:\/\/message\/[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(e.citationUrl))this.add({...e,url:e.citationUrl,kind:'conversation',title:'Earlier '+e.speaker+' message in '+String(e.title).slice(0,100)});this.attempts.push({kind:'conversation',purpose,status:value.evidence?.length?'matches':'no_matches'});return;}
    const kind = name.startsWith('cap_memory_') ? 'memory' : name.startsWith('cap_web_') ? 'web' : null;
    if (!kind) return; this.active = true;
    const status = !value || value.error || value.permissionDenied ? 'failed' : value.status || (value.insufficient ? 'no_matches' : 'returned');
    this.attempts.push({kind, purpose, status});
    if (status === 'failed' || ['budget_exhausted', 'source_unavailable', 'partial'].includes(status)) this.failures.push(kind + ' check incomplete: ' + status);
    if (kind === 'memory') {
      if (!value?.evidence?.length || status === 'failed') this.verificationRequired = true;
      for (const e of value?.evidence || []) if (typeof e.citationUrl === 'string' && typeof e.text === 'string' && e.text.trim()) this.add({url: e.citationUrl, kind, title: String(e.title || 'Saved source').slice(0, 160), strength: 'excerpt', sourceHash: e.sha256});
    } else {
      for (const e of [...(value?.sources || []), ...(value?.sourceId ? [value] : [])]) {
        if (typeof e.url !== 'string' || !/^https:\/\//i.test(e.url) || typeof e.text !== 'string' || !e.text.trim()) continue;
        const source = {url: e.url, kind, title: String(e.title || 'Web page').slice(0, 160), strength: e.sourceType === 'search_preview' || e.unavailable ? 'preview-or-unavailable' : 'read-page',
          jobId: e.jobId || value.jobId, sourceId: e.sourceId, fetchedAt: e.fetchedAt, coverage: e.coverage};
        this.add(source);
        for (const anchor of e.anchors || []) if (/^c\d+$/.test(anchor.id)) this.add({...source, url: e.url.split('#')[0] + '#' + anchor.id});
      }
      // Search result previews are deliberately not promoted into read-page support.
    }
  }
  check(args) {
    const fields = ['claim', 'support', 'sourceUrls', 'issues', 'supportQuery', 'challengeQuery', 'publicSearchSafe'];
    assert.ok(args && Object.keys(args).every(k => fields.includes(k)) && fields.every(k => Object.hasOwn(args, k)), 'Complete the evidence assessment');
    for (const key of ['claim', 'supportQuery', 'challengeQuery']) assert.ok(typeof args[key] === 'string' && args[key].trim() && args[key].length <= 500);
    assert.ok(['adequate', 'weak', 'none'].includes(args.support));
    assert.ok(Array.isArray(args.sourceUrls) && args.sourceUrls.length <= 12 && args.sourceUrls.every(s => typeof s === 'string' && s.length <= 2048));
    assert.ok(Array.isArray(args.issues) && args.issues.length <= 8 && args.issues.every(s => typeof s === 'string' && s.length <= 250));
    assert.equal(typeof args.publicSearchSafe, 'boolean');
    assert.notEqual(args.supportQuery.trim().toLowerCase(), args.challengeQuery.trim().toLowerCase(), 'Supporting and challenging queries must differ');
    this.active = true; this.firstClaim ||= args.claim.trim(); this.assessment = structuredClone(args);
    const unknown = args.sourceUrls.filter(url => !this.sources.has(url));
    const weak = args.support !== 'adequate' || args.issues.length > 0 || args.sourceUrls.length === 0 || unknown.length > 0 ||
      args.sourceUrls.some(url => ['unverified-assistant', 'preview-or-unavailable'].includes(this.sources.get(url)?.strength));
    this.verificationRequired ||= weak;
    this.assessmentWeak = weak;
    if (!this.plan) this.plan = structuredClone(args);
    return {schema: 'inferint.answer-check/1', support: weak ? 'low' : 'sourced, model-assessed', unknownSourceUrls: unknown,
      verificationRequired: this.verificationRequired, next: weak ? 'Check supporting and contradicting sources in fallback order, then reassess; unresolved issues stay low confidence.' : 'Cite exact sources near claims; source identity does not independently establish entailment.',
      observedSources: args.sourceUrls.filter(url => this.sources.has(url)).map(url => ({url, kind: this.sources.get(url).kind, strength: this.sources.get(url).strength}))};
  }
  rescue() {
    this.rescueUsed = true;
    const claim = this.question.trim().slice(0, 350), plan = {claim, support: 'weak', sourceUrls: [], issues: ['Answer support was not established before finalization'],
      supportQuery: claim, challengeQuery: claim + ' conflicting evidence exceptions corrections', publicSearchSafe: safePublicQuery(claim)};
    if (!this.plan) {this.check(plan);} this.verificationRequired = true;
  }
  next(offered) {
    if (!this.plan) return null;
    const names = new Set(offered.map(t => t.function.name)), plan = this.plan;
    if (!this.attempts.some(a => a.kind === 'memory') && !this.automatic.has('memory')) {
      this.automatic.add('memory');
      if (names.has('cap_memory_search')) return {name: 'cap_memory_search', args: {query: plan.claim}, purpose: 'context'};
      this.limitations.push('Memory search unavailable'); this.attempts.push({kind: 'memory', purpose: 'context', status: 'unavailable'});
    }
    if (!this.verificationRequired) return null;
    for (const purpose of ['support', 'challenge']) {
      const id = 'web-' + purpose; if (this.automatic.has(id)) continue; this.automatic.add(id);
      const query = purpose === 'support' ? plan.supportQuery : plan.challengeQuery;
      if (plan.publicSearchSafe && safePublicQuery(query)) {
        if (names.has('cap_web_research')) return {name: 'cap_web_research', args: {query, mode: 'quick', pages: 2}, purpose};
        if (names.has('cap_web_search')) return {name: 'cap_web_search', args: {query, mode: 'quick'}, purpose};
      }
      const reason = !names.has('cap_web_research') && !names.has('cap_web_search') ? 'Web ' + purpose + ' check unavailable' : 'Web ' + purpose + ' check skipped: no safe public query';
      this.limitations.push(reason); this.attempts.push({kind: 'web', purpose, status: 'unavailable'});
    }
    for (const purpose of ['support', 'challenge']) {
      const id = 'history-' + purpose; if (this.automatic.has(id)) continue; this.automatic.add(id);
      return {name: 'cap_conversation_search', args: {query: purpose === 'support' ? plan.supportQuery : plan.challengeQuery, purpose}, purpose};
    }
    return null;
  }
  needsRescue() {return this.active && !this.rescueUsed && (!this.assessment || this.verificationRequired && !this.automatic.has('history-challenge'));}
  finish(answer) {
    if (!this.active) return null;
    const links = citations(answer), known = links.filter(c => this.sources.has(c.url)), unknown = links.filter(c => !this.sources.has(c.url));
    const issues = [...this.failures];
    if (!this.assessment || this.assessmentWeak) issues.push('Claim support remains unverified');
    if (this.assessment) issues.push(...this.assessment.issues);
    if (this.assessment && this.assessment.claim.trim() !== this.firstClaim) issues.push('The assessed claim changed after verification');
    if (!known.length) issues.push('No claim-level citation to checked evidence');
    if (unknown.length) issues.push('Citations include unchecked sources or offsets');
    if (this.verificationRequired && !this.automatic.has('history-challenge')) issues.push('Supporting and challenging checks incomplete');
    const urls = [...new Set([...known.map(c => c.url), ...(this.assessment?.sourceUrls || []).filter(url => this.sources.has(url))])].slice(0, 12);
    const sources = urls.map(url => this.sources.get(url));
    if (!sources.length || sources.every(s => ['unverified-assistant', 'preview-or-unavailable'].includes(s.strength))) issues.push('Only inference, previews or earlier assistant assertions support the answer');
    const unresolved = [...new Set(issues)].slice(0, 12), low = unresolved.length > 0;
    const kinds = [...new Set(sources.map(s => ({memory: 'Memory', web: 'Web', conversation: 'Conversation history'}[s.kind])))];
    if (low || !kinds.length) kinds.push('Model inference (unverified)');
    const sourceLinks = sources.slice(0, 6).map(s => '[' + s.title.replace(/[\[\]\n]/g, ' ') + '](' + s.url + ')');
    const footer = '\n\n' + (low ? '**Confidence: low.** ' : '') + 'Basis: ' + [...new Set(kinds)].join('; ') + '.' +
      (sourceLinks.length ? '\nSources consulted: ' + sourceLinks.join(' · ') : '') +
      (low ? '\nUnresolved: ' + unresolved.join('; ') + '.' : '\nSource identity checked; factual support is model-assessed.') +
      (this.limitations.length ? '\nChecks unavailable: ' + [...new Set(this.limitations)].join('; ') + '.' : '');
    return {schema: 'inferint.answer-grounding/1', question: this.question.slice(0, 500), confidence: low ? 'low' : 'sourced', origins: [...new Set(kinds)],
      issues: unresolved, limitations: [...new Set(this.limitations)], sources, checks: this.attempts, semanticSupportIndependentlyVerified: false, footer};
  }
}
module.exports = {AnswerGrounding, TOOLS, INSTRUCTIONS, needsEvidence, safePublicQuery, citations};
