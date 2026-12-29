'use strict';
const crypto = require('node:crypto'), path = require('node:path');
const {Worker} = require('node:worker_threads');
const network = require('./network.cjs');
const {WebRepository, DEFAULT, hash, uid} = require('./repository.cjs');
const {classify, clean, linksFrom} = require('./extract.cjs');
const {TOOLS}=require('./tools.cjs');
class WebService {
  constructor({runtime, notify = () => {}, fetchPage = network.request, parsePage = null, resolvePage = network.resolve}) {
    Object.assign(this, {runtime, notify, fetchPage, parsePage, resolvePage}); this.repo = new WebRepository(runtime); this.jobs = new Map(); this.controllers = new Map(); this.robots = new Map(); this.running = 0; this.origins = new Map(); this.waiters = [];
    for (const row of runtime.db.prepare('SELECT id,manifest FROM assets').all()) {const asset=JSON.parse(row.manifest);if(asset.ownerId==='web-share')runtime.assets.discard(row.id,'web-share','local-owner');}
    for (const job of this.repo.list(1000)) {let changed=false;if(job.phase==='running'){job.phase='paused';job.reason='Inferint restarted; no page or tool was replayed';changed=true;}for(const g of job.automatic||[])if(g.state==='ready'){let lost=true;try{const s=this.repo.source(job,g.sourceId);lost=!!s.unavailable||!s.text;}catch{}if(lost){g.state='paused';g.reason='Session-only evidence was lost on restart; watch and share this page again';const h=job.handoffs.find(h=>h.id===g.handoffId);if(h&&h.expires>Date.now()){h.state='waiting';delete h.sourceId;for(const p of job.pages)if(p.sourceId===g.sourceId){delete p.sourceId;p.status='assistance';}job.phase='waiting_user';}job.reason=g.reason;changed=true;}}if(changed)this.repo.save(job);}
  }
  authority() {return this.runtime.authorize({feature: 'web', provider: 'web.public', revision: this.runtime.revision('web')});}
  settings() {const config = this.repo.settings(); return {...config, braveKey: undefined, braveConfigured: !!config.braveKey, revision: this.repo.settingsRevision()};}
  configure(input) {
    if (!input || typeof input !== 'object' || Object.keys(input).some(k => ![...Object.keys(DEFAULT), 'expectedRevision','clearBraveKey'].includes(k))) throw Error('Invalid web settings');
    if (input.expectedRevision !== this.repo.settingsRevision()) throw Error('Web settings changed; refresh before saving');
    const next = {...this.repo.settings()}; for (const key of Object.keys(DEFAULT)) if (input[key] !== undefined && !(key === 'braveKey' && !input[key])) next[key] = input[key]; if (input.clearBraveKey === true) next.braveKey = '';
    if (!['assisted','brave','searxng'].includes(next.searchMode) || typeof next.assistance !== 'boolean' || !/^(?:ALL|[A-Z]{2})$/.test(next.country) || !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(next.language)) throw Error('Invalid search provider or language');
    if(!['bing','google','duckduckgo'].includes(next.browserSearch))throw Error('Invalid browser search engine');
    if (typeof next.braveKey !== 'string' || next.braveKey.length > 512 || /[^\x21-\x7e]/.test(next.braveKey)) throw Error('Invalid Brave API key');
    if (next.searchMode === 'brave' && !next.braveKey) throw Error('Enter your Brave Search API key');
    if (typeof next.searxngUrl !== 'string' || next.searxngUrl.length > 2048) throw Error('Invalid SearXNG URL');
    if (next.searxngUrl) {let u=new URL(next.searxngUrl);if(!(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&!u.username&&!u.password&&!u.hash))u=network.address(next.searxngUrl); if (u.search) throw Error('Use a SearXNG base URL without query parameters'); next.searxngUrl = u.href.replace(/\/$/, '');}
    if (next.searchMode === 'searxng' && !next.searxngUrl) throw Error('Enter your HTTPS SearXNG instance');
    for (const [key, max] of [['quickPages',30],['researchPages',60],['cacheHours',24]]) if (!Number.isSafeInteger(next[key]) || next[key] < 1 || next[key] > max) throw Error('Invalid '+key+' budget');
    this.cancelAll('Web settings changed'); this.repo.configure(next); this.changed(); return this.settings();
  }
  changed() {this.notify({type: 'web-changed'});}
  load(id) {if (!this.jobs.has(id)) this.jobs.set(id, this.repo.job(id)); return this.jobs.get(id);}
  job(args, context, mode = 'quick') {
    this.authority(); if (context.chatId && !uid(context.chatId) || context.turnId && !uid(context.turnId)) throw Error('Invalid web conversation scope');
    let id = args.jobId || this.repo.latest(context.chatId, context.turnId), job;
    if (id) {
      job = this.load(id); if ((job.chatId || null) !== (context.chatId || null)) throw Error('Research job belongs to another conversation');
      if (job.authority !== this.runtime.revision('web') || job.settings !== this.repo.settingsRevision()) throw Error('Research permissions or provider changed; start a new research job');
      if (['cancelled','deleted'].includes(job.phase)) throw Error('Research job was cancelled');
      return job;
    }
    if (!['quick','research'].includes(mode)) throw Error('Invalid research mode');
    const config = this.repo.settings(); id = crypto.randomUUID(); job = {id, chatId: context.chatId || null, turnId: context.turnId || null, created: Date.now(), mode, authority: this.runtime.revision('web'), settings: this.repo.settingsRevision(), phase: 'ready', sources: [], pages: [], batches: [], handoffs: [], reads: 0, searches: 0, spentMs: 0, maxPages: mode === 'research' ? config.researchPages : config.quickPages, resume: 0, consumedResume: 0};
    this.jobs.set(id, job); this.repo.save(job); this.changed(); return job;
  }
  summary(job) {const grants=job.automatic||[],ready=grants.find(g=>g.state==='ready'&&g.expires>Date.now()),watching=grants.some(g=>g.state==='watching'&&g.expires>Date.now());return {id: job.id, chatId: job.chatId,turnId:job.turnId,automatic:ready?{state:'ready',grantId:ready.id,expires:ready.expires,route:ready.route||null}:watching?{state:'watching'}:grants.length?{state:grants.at(-1).expires<Date.now()&&['watching','ready'].includes(grants.at(-1).state)?'expired':grants.at(-1).state,reason:grants.at(-1).reason}:null, phase: job.phase, reason: job.reason || null, mode: job.mode, pages: job.reads, maxPages: job.maxPages, searches: job.searches, sourceCount: job.sources.length, updated: job.updated, sequence: job.sequence, resumeReady: job.resume > job.consumedResume, pending: job.handoffs.filter(h => h.state === 'waiting').map(h => ({id: h.id, url: network.redacted(h.url).slice(0,500), reason: h.reason, kind: h.kind, expires: h.expires})).slice(0,6)};}
  status() {try {return {available: !!this.runtime.queue.key, settings: this.settings(), jobs: this.repo.list(15).map(j => this.summary(this.jobs.get(j.id) || j))};} catch {return {available: false, settings: null, jobs: [], error: 'Protected web storage is unavailable'};}}
  check(job) {this.authority(); if (job.authority !== this.runtime.revision('web') || job.settings !== this.repo.settingsRevision() || ['cancelled','deleted'].includes(job.phase)) throw Error('Web research authority changed'); if (job.spentMs >= 300000) throw Error('Research active-time budget exhausted');}
  async slot(origin, signal) {
    while (this.running >= 4 || (this.origins.get(origin) || 0) >= 2) {
      signal.throwIfAborted(); await new Promise((resolve, reject) => {const row = {resolve, reject}; this.waiters.push(row); const abort = () => {this.waiters = this.waiters.filter(x => x !== row); reject(signal.reason);}; row.finish = () => {signal.removeEventListener('abort', abort); resolve();}; signal.addEventListener('abort', abort, {once: true});});
    }
    signal.throwIfAborted(); this.running++; this.origins.set(origin, (this.origins.get(origin) || 0)+1);
    return () => {this.running--; this.origins.set(origin, this.origins.get(origin)-1); for (const row of this.waiters.splice(0)) row.finish();};
  }
  async parse(input) {
    if (this.parsePage) return this.parsePage(input);
    const worker = new Worker(path.join(__dirname, 'parser-worker.cjs'), {resourceLimits: {maxOldGenerationSizeMb: 128, stackSizeMb: 4}}); let timer;
    try {return await new Promise((resolve, reject) => {timer = setTimeout(() => reject(Error('Page parsing deadline reached')), 5000); worker.once('error', reject); worker.once('exit', code => {if (code) reject(Error('Page parser exceeded its resource budget'));}); worker.once('message', value => value.error ? reject(Error(value.error)) : resolve(value.result)); worker.postMessage(input);});} finally {clearTimeout(timer); await worker.terminate();}
  }
  handoff(job, url, reason, kind = 'page') {
    const existing = job.handoffs.find(h => h.url === url && h.state === 'waiting' && h.kind === kind);
    if (existing) return this.waiting(job, existing);
    if (!this.repo.settings().assistance) return {status: reason, jobId: job.id, url: network.redacted(url), assistanceDisabled: true};
    const item = {id: crypto.randomUUID(), url, reason, kind, state: 'waiting', expires: Date.now()+86400000}; job.handoffs.push(item); job.phase = 'waiting_user'; job.reason = reason; this.repo.save(job); this.changed(); return this.waiting(job, item);
  }
  waiting(job, item) {return {status: 'needs_input', jobId: job.id, handoffId: item.id, reason: item.reason, url: network.redacted(item.url), message: 'Use Web research assistance in Inferint. Open this page in your normal browser, complete login/verification if needed, and share the page. Stop web retries until assistance is ready.'};}
  sourceView(job, source, offset = 0, max = 16000) {
    const body = source.text || '', text = body.slice(offset, offset+max), paragraphs = text.split(/\n\s*\n|\n/).filter(Boolean), anchors = []; let at = offset;
    for (const paragraph of paragraphs) {const start = body.indexOf(paragraph, at); anchors.push({id: 'c'+start, offset: start, text: paragraph.slice(0,1600)}); at = start+paragraph.length; if (anchors.length >= 16) break;}
    return {status: source.unavailable && !body ? 'source_unavailable' : source.status, untrusted:true,cache:source.reusedFromCache?{cached:true,originalFetchedAt:source.originalFetchedAt}:null,jobId: job.id, sourceId: source.id, url: source.url, title: source.title, sourceType: source.sourceType, extractionMode: source.extractionMode, fetchedAt: source.fetchedAt, contentHash: source.contentHash, coverage: source.coverage, offset, text, anchors, links: (source.links || []).slice(0,20), totalLinks:(source.links||[]).length, comments: (source.comments || []).slice(0,20), nextOffset: offset+text.length < body.length ? offset+text.length : null, totalCharacters: body.length, retained: source.retained, unavailable: source.unavailable || null};
  }
  async robotsCheck(url, signal) {
    const u = network.address(url), cache = this.robots.get(u.origin);
    if (cache && cache.expires > Date.now()) return cache.allowedAll || network.robotsAllowed(cache.text, u.href);
    let text = '', allowedAll = false;
    try {const res = await this.fetchPage(u.origin+'/robots.txt', {signal, maxBytes: 65536, timeout: 10000, redirects: 2}); if (res.status >= 500 || res.status === 429) text='User-agent: *\nDisallow: /'; else if (res.status >= 400) allowedAll = true; else text = res.bytes.toString('utf8');}
    catch (error) {signal.throwIfAborted();text='User-agent: *\nDisallow: /';}
    this.robots.set(u.origin, {text, allowedAll, expires: Date.now()+300000}); return allowedAll || network.robotsAllowed(text, u.href);
  }
  async open(job, value, signal, {assisted = false} = {}) {
    this.check(job); const url = network.address(value).href;
    job.question ||= 'Read and explain '+network.redacted(url);
    const pending = job.handoffs.find(h => h.url === url && h.state === 'waiting'); if (pending) return this.waiting(job, pending);
    const previous = job.pages.find(p => p.url === url && p.sourceId); if (previous) return this.sourceView(job, this.repo.source(job, previous.sourceId));
    if(!assisted&&(job.cooldowns?.[new URL(url).origin]||0)>Date.now())return {status:'rate_limited',jobId:job.id,url:network.redacted(url),message:'This origin is still in its rate-limit cooldown; no request was repeated'};
    if (job.reads >= job.maxPages) return {status: 'budget_exhausted', jobId: job.id, message: 'Research page budget reached; saved sources remain readable'};
    job.reads++; const page = {url, status: 'fetching'}; job.pages.push(page); job.phase = 'running'; this.repo.save(job); this.changed();
    if (assisted || /(^|\.)reddit\.com$/.test(new URL(url).hostname)) {page.status='assistance';return this.handoff(job, url, /reddit\.com$/.test(new URL(url).hostname) ? 'reddit_assistance' : 'browser_requested');}
    const cacheKey = hash(url), cached = this.repo.cache(cacheKey);
    if (cached) {const source = this.repo.addSource(job, {...cached, reusedFromCache: true, originalFetchedAt: cached.fetchedAt}, {cacheKey, ttl: this.repo.settings().cacheHours*3600000}); page.sourceId = source.id; page.status = source.status; job.phase = 'ready'; this.repo.save(job); return this.sourceView(job, source);}
    if(job.browserOrigins?.[new URL(url).origin]){page.status='assistance';return this.handoff(job,url,job.browserOrigins[new URL(url).origin]);}
    const release = await this.slot(new URL(url).origin, signal), started = Date.now();
    try {
      if(job.browserOrigins?.[new URL(url).origin])return this.handoff(job,url,job.browserOrigins[new URL(url).origin]);
      if (!await this.robotsCheck(url, signal)) {page.status = 'policy_blocked'; return this.handoff(job, url, 'automated_read_restricted');}
      const response = await this.fetchPage(url, {signal, timeout: Math.min(30000, 300000-job.spentMs)}); this.check(job); signal.throwIfAborted();
      const finalUrl = network.address(response.url).href;
      page.finalUrl=finalUrl;
      if (new URL(finalUrl).origin !== new URL(url).origin && !await this.robotsCheck(finalUrl, signal)) return this.handoff(job, finalUrl, 'automated_read_restricted');
      if(response.status===429){page.status='rate_limited';job.cooldowns||={};const retry=String(response.headers['retry-after']||''),seconds=/^\d+$/.test(retry)?Number(retry):Math.max(60,(Date.parse(retry)-Date.now())/1000||60);job.cooldowns[new URL(finalUrl).origin]=Date.now()+Math.min(86400,Math.max(1,seconds))*1000;job.reason='The site limited requests; its cooldown is active';return {status:'rate_limited',jobId:job.id,url:network.redacted(finalUrl),retryAfter:retry.slice(0,100),message:'The site limited requests. No automatic retry was made.'};}
      if([404,410].includes(response.status)){page.status='content_removed';return {status:'content_removed',jobId:job.id,url:network.redacted(finalUrl)};}
      if(response.headers['cf-mitigated']==='challenge'){page.status='challenge_required';job.browserOrigins||={};job.browserOrigins[new URL(finalUrl).origin]='challenge_required';return this.handoff(job,finalUrl,'challenge_required');}
      const contentType=response.headers['content-type']||'',charset=/charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(contentType)?.[1]||'utf-8';let html;try{html=new TextDecoder(charset).decode(response.bytes);}catch{html=new TextDecoder('utf-8').decode(response.bytes);}
      const extracted = await this.parse({html, url: finalUrl, contentType, status: response.status, headers: {'cf-mitigated': response.headers['cf-mitigated']}});
      this.check(job); signal.throwIfAborted(); page.status = extracted.status;
      if (['challenge_required','login_required','access_denied','javascript_required','empty','unsupported_type'].includes(extracted.status)) {if(['challenge_required','login_required'].includes(extracted.status)){job.browserOrigins||={};job.browserOrigins[new URL(finalUrl).origin]=extracted.status;}return this.handoff(job, finalUrl, extracted.status);}
      if (extracted.status === 'rate_limited') return {status: 'rate_limited', jobId: job.id, url: network.redacted(finalUrl), retryAfter: String(response.headers['retry-after'] || '').slice(0,100), message: 'The site limited requests. No automatic retry was made.'};
      if (extracted.status !== 'ok') return {status: extracted.status, jobId: job.id, url: network.redacted(finalUrl)};
      const cacheControl=response.headers['cache-control']||'',retain=!/no-store|private/i.test(cacheControl),maxAge=/(?:^|,)\s*max-age\s*=\s*(\d+)/i.exec(cacheControl)?.[1],ttl=maxAge===undefined?this.repo.settings().cacheHours*3600000:Math.min(this.repo.settings().cacheHours*3600000,Number(maxAge)*1000);
      const source = this.repo.addSource(job, {...extracted, contentType, url: network.redacted(finalUrl), sourceType: 'page', contentHash: hash(extracted.text)}, {cacheKey: retain&&ttl>0 ? cacheKey : null, retain, ttl:ttl||this.repo.settings().cacheHours*3600000}); page.sourceId = source.id; return this.sourceView(job, source);
    } catch (error) {signal.throwIfAborted(); page.status = 'network_error';job.reason='Page read failed: '+error.message.slice(0,200); return {status: 'network_error', jobId: job.id, url: network.redacted(url), message: error.message.slice(0,300), assistanceAvailable: this.repo.settings().assistance};}
    finally {release(); job.spentMs += Date.now()-started; if (!['cancelled','paused','deleted'].includes(job.phase)) job.phase = job.handoffs.some(h => h.state === 'waiting') ? 'waiting_user' : 'ready'; if(job.phase!=='deleted')this.repo.save(job); this.changed();}
  }
  async search(job, args, signal) {
    this.check(job); if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 2000) throw Error('Enter a search query under 2000 characters');
    job.question ||= args.query.trim();
    if (args.sites !== undefined && (!Array.isArray(args.sites) || args.sites.length > 5 || args.sites.some(s => typeof s !== 'string' || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(s)))) throw Error('Use up to five site hostnames');
    if (args.freshness && !['day','week','month','year'].includes(args.freshness)) throw Error('Invalid freshness filter');
    const query = args.query.trim()+(args.sites?.length ? ' ('+args.sites.map(s => 'site:'+s).join(' OR ')+')' : ''), key = hash([query,args.freshness]);
    const cached = job.batches.find(b => b.key === key); if (cached) return {status: 'ok', jobId: job.id, results: cached.results, evidence: 'Search previews only; open the original pages before citing their full content'};
    const pending = job.handoffs.find(h => h.searchKey === key && h.state === 'waiting'); if (pending) return this.waiting(job, pending);
    if (job.searches >= 3) return {status: 'budget_exhausted', jobId: job.id, message: 'Search refinement budget reached'};
    job.searches++; this.repo.save(job); const config = this.repo.settings();
    if (config.searchMode === 'assisted') {const base={bing:'https://www.bing.com/search?q=',google:'https://www.google.com/search?q=',duckduckgo:'https://duckduckgo.com/?q='}[config.browserSearch],link=base+encodeURIComponent(query), result = this.handoff(job, link, 'assisted_search', 'search'); const item = job.handoffs.find(h => h.id === result.handoffId); if (item) {item.searchKey = key; this.repo.save(job);} return result;}
    let url, headers = {};
    if (config.searchMode === 'brave') {url = new URL('https://api.search.brave.com/res/v1/web/search'); url.searchParams.set('q', query); url.searchParams.set('count', '20'); url.searchParams.set('country', config.country); url.searchParams.set('search_lang', config.language); url.searchParams.set('extra_snippets','true'); if (args.freshness) url.searchParams.set('freshness', {day:'pd',week:'pw',month:'pm',year:'py'}[args.freshness]); headers['X-Subscription-Token'] = config.braveKey;}
    else {url = new URL(config.searxngUrl.replace(/\/$/, '')+(config.searxngUrl.endsWith('/search') ? '' : '/search')); url.searchParams.set('q', query); url.searchParams.set('format', 'json'); url.searchParams.set('language', config.language); if (args.freshness) url.searchParams.set('time_range', args.freshness);}
    const started = Date.now();
    try {
      const response = await this.fetchPage(url.href, {signal, headers, redirects: 0, maxBytes: 2*1024**2, timeout: 20000,...(config.searchMode==='searxng'&&url.hostname==='127.0.0.1'&&url.protocol==='http:'?{loopbackSearch:{origin:url.origin,pathname:url.pathname}}:{})}); this.check(job); signal.throwIfAborted();
      if (response.status === 429) return {status: 'rate_limited', jobId: job.id, retryAfter: String(response.headers['retry-after'] || ''), message: 'Search provider quota/rate limit reached; no provider was substituted'};
      if (response.status !== 200) return {status: 'provider_error', jobId: job.id, message: 'Search provider returned HTTP '+response.status+'. Check its key, quota and JSON API configuration.'};
      const data = JSON.parse(response.bytes.toString('utf8')), values = config.searchMode === 'brave' ? data.web?.results : data.results;
      if (!Array.isArray(values)) throw Error('Search provider returned an unsupported response');
      const seen = new Set(), results = [];
      for (const item of values.slice(0,60)) {try {const target = network.address(item.url).href; if (seen.has(target)) continue; seen.add(target); results.push({id: 'r'+(results.length+1), url: network.redacted(target), title: clean(item.title,300), snippet: clean(item.description || item.content,1500), published: clean(item.page_age || item.publishedDate,100), evidence: 'search_preview'}); if (results.length === 20) break;} catch {}}
      job.batches.push({key, results, provider: config.searchMode, fetchedAt: Date.now()}); this.repo.save(job); this.changed(); return {status: 'ok', jobId: job.id, results, evidence: 'Search previews; original pages have not been opened yet'};
    } catch (error) {signal.throwIfAborted(); return {status: 'provider_error', jobId: job.id, message: error.message.slice(0,300)};} finally {job.spentMs += Date.now()-started; this.repo.save(job);}
  }
  async research(job, args, signal) {
    const pages = args.pages ?? Math.min(30, job.maxPages); if (!Number.isSafeInteger(pages) || pages < 1 || pages > 30) throw Error('Research opens 1-30 pages within the job budget');
    const search = await this.search(job, args, signal); if (search.status !== 'ok') {job.researchPlan = {query: args.query, sites: args.sites, freshness: args.freshness, pages}; this.repo.save(job); return search;}
    return this.openResults(job, search.results, pages, signal);
  }
  async openResults(job, results, count, signal) {
    if(job.reads>=job.maxPages)return {status:'budget_exhausted',jobId:job.id,message:'Page budget reached; read the sources already saved for this job'};
    const outcomes = await Promise.all(results.slice(0,Math.min(count, job.maxPages-job.reads)).map(item => this.open(job, item.url, signal)));
    const sources = outcomes.filter(r => r.sourceId).map(r => ({...r, text: r.text.slice(0,3000), anchors: r.anchors.slice(0,3), links: r.links.slice(0,8), comments: undefined}));
    const waiting = outcomes.filter(r => r.status === 'needs_input');
    return {status: waiting.length ? 'needs_input' : sources.length ? 'ok' : 'partial', jobId: job.id, sources, outcomes: outcomes.filter(r => !r.sourceId), message: waiting.length ? 'Some sources need browser assistance. Saved evidence remains available; stop retries and let the user assist.' : 'Use saved source IDs to read more. Cite actual page evidence and report missing coverage.'};
  }
  async tool(input) {
    if (!input || Object.keys(input).some(k => !['name','args','context','requestId'].includes(k)) || !uid(input.requestId)) throw Error('Invalid web tool request');
    const allowed = TOOLS.find(t => t.function.name === input.name), args = input.args;
    if (!allowed || !args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => !Object.hasOwn(allowed.function.parameters.properties,k))) throw Error('Unsupported web tool or arguments');
    for (const field of allowed.function.parameters.required) if (args[field] === undefined) throw Error('Missing web argument: '+field);
    const context = input.context || {}; if (Object.keys(context).some(k => !['chatId','turnId'].includes(k))) throw Error('Invalid web tool scope');
    if(args.mode!==undefined&&!['quick','research'].includes(args.mode)||args.assisted!==undefined&&typeof args.assisted!=='boolean')throw Error('Invalid web mode');
    const job = this.job(args, context, args.mode || (input.name.endsWith('research') ? 'research' : 'quick')), controller = new AbortController();
    this.controllers.set(input.requestId, {controller, jobId: job.id});
    try {
      if (input.name === 'cap_web_search') return await this.search(job,args,controller.signal);
      if (input.name === 'cap_web_open') return await this.open(job,args.url,controller.signal,{assisted:args.assisted === true});
      if (input.name === 'cap_web_research') return await this.research(job,args,controller.signal);
      if (input.name === 'cap_web_read') {if (!Number.isSafeInteger(args.offset ?? 0) || (args.offset ?? 0) < 0 || !Number.isSafeInteger(args.maxCharacters ?? 16000) || (args.maxCharacters ?? 16000) < 1000 || (args.maxCharacters ?? 16000) > 20000) throw Error('Invalid source read range'); return this.sourceView(job,this.repo.source(job,args.sourceId),args.offset || 0,args.maxCharacters || 16000);}
      if (!Array.isArray(args.linkIds) || args.linkIds.length < 1 || args.linkIds.length > 4) throw Error('Choose 1-4 links');
      const source = this.repo.source(job,args.sourceId), links = args.linkIds.map(id => source.links.find(l => l.id === id)); if (links.some(l => !l)) throw Error('A link ID was not present in the saved source');
      const results = await Promise.all(links.map(l => this.open(job,l.url,controller.signal))); return {status: results.some(r => r.status === 'needs_input') ? 'needs_input' : 'ok', jobId:job.id, results};
    } finally {this.controllers.delete(input.requestId); this.changed();}
  }
  abortRequest(id) {this.controllers.get(id)?.controller.abort(Error('Web request cancelled')); return {cancelled:true};}
  cancelAll(reason = 'Web access was disabled') {for (const entry of this.controllers.values()) entry.controller.abort(Error(reason)); for (const job of this.jobs.values()) if (['running','waiting_user','ready'].includes(job.phase)) {job.phase = 'paused'; job.reason = reason; this.repo.save(job);} this.changed();}
  cancelJob(id) {const job = this.load(id); for (const [requestId, entry] of this.controllers) if (entry.jobId === id) this.abortRequest(requestId); job.phase='cancelled'; for(const h of job.handoffs)if(h.state==='waiting')h.state='cancelled'; this.repo.save(job); this.changed(); return this.summary(job);}
  decline({handoffId}) {this.authority(); if (!uid(handoffId)) throw Error('Invalid browser request'); for (const row of this.repo.list(1000)) {const job = this.jobs.get(row.id) || row; const item = job.handoffs.find(h => h.id === handoffId); if (!item) continue; this.check(job); if (item.state !== 'waiting') throw Error('This browser request was already shared, declined or expired'); item.state = 'declined'; item.declinedAt = Date.now(); job.phase = job.handoffs.some(h => h.state === 'waiting') ? 'waiting_user' : 'ready'; job.reason = 'A page request was declined; answering from the model\'s own knowledge with an inference-only advisory'; this.repo.save(job); this.changed(); return this.summary(job);} throw Error('Browser request not found');}
  async handoffLink(id) {this.authority(); for (const job of this.repo.list(1000)) {const current=this.jobs.get(job.id)||job, item=current.handoffs.find(h=>h.id===id);if(item){this.check(current);if(item.state!=='waiting'||item.expires<Date.now())throw Error('Browser request expired or was already shared');await this.resolvePage(network.address(item.url));return {url:item.url,jobId:current.id,chatId:current.chatId};}} throw Error('Browser request not found');}
  async grantWatch({handoffId,route=null}) {const ref=await this.handoffLink(handoffId),job=this.load(ref.jobId);job.automatic ||= [];for(const g of job.automatic)if(g.handoffId===handoffId&&['watching','ready'].includes(g.state))g.state='cancelled';if(job.automatic.length>=60)throw Error('Browser watch budget reached');const grant={id:crypto.randomUUID(),handoffId,route,state:'watching',expires:Math.min(Date.now()+15*60000,job.handoffs.find(h=>h.id===handoffId).expires)};job.automatic.push(grant);this.repo.save(job);this.changed();return {...ref,grantId:grant.id,expires:grant.expires,turnId:job.turnId};}
  pauseAutomatic({jobId,grantId,reason='Browser watch stopped'}) {const job=this.load(jobId),grant=job.automatic?.find(g=>g.id===grantId);if(grant&&['watching','ready'].includes(grant.state)){grant.state='paused';grant.reason=String(reason).slice(0,200);this.repo.save(job);this.changed();}return {paused:true};}
  async share({handoffId, assetId,grantId}) {
    try {return await this.acceptShare({handoffId,assetId,grantId});} finally {if(uid(assetId))this.runtime.assets.discard(assetId,'web-share','local-owner');}
  }
  async acceptShare({handoffId, assetId,grantId}) {
    this.authority(); if(!uid(handoffId)||!uid(assetId))throw Error('Invalid browser share');
    const ref=await this.handoffLink(handoffId),job=this.load(ref.jobId),item=job.handoffs.find(h=>h.id===handoffId);
    const record=this.runtime.db.prepare('SELECT manifest FROM assets WHERE id=?').get(assetId);if(!record)throw Error('Shared-page upload missing');const asset=JSON.parse(record.manifest);
    if(asset.ownerId!=='web-share'||asset.audienceId!=='local-owner'||asset.mime!=='application/json'||asset.bytes>3*1024**2)throw Error('Invalid shared-page scope');
    const chunks=[];for(let i=0;i<asset.index.length;i++)chunks.push(Buffer.from(this.runtime.assets.read({id:assetId,ownerId:'web-share',audienceId:'local-owner',sequence:i}).data,'base64'));
    const bytes=Buffer.concat(chunks);if(bytes.length!==asset.bytes||hash(bytes)!==asset.sha256)throw Error('Shared page integrity failed');const value=JSON.parse(bytes.toString('utf8'));
    if(!value||Object.keys(value).some(k=>!['url','title','text','links','comments','retain','coverage','method'].includes(k))||typeof value.text!=='string'||Buffer.byteLength(value.text)>2*1024**2||typeof value.title!=='string'||value.title.length>500||typeof value.retain!=='boolean')throw Error('Invalid shared-page content');
    const actual=network.address(value.url),expected=network.address(item.url);if(!require('./browser-helper/common.js').samePage(actual.href,expected.href))throw Error('Share the requested page, not a different website, path or query');
    if(item.kind==='search'&&actual.searchParams.get('q')!==expected.searchParams.get('q'))throw Error('Share the requested search query');
    await this.resolvePage(actual);this.check(job);if(item.state!=='waiting')throw Error('This browser request was already shared');const grant=grantId&&job.automatic?.find(g=>g.id===grantId&&g.handoffId===handoffId);if(grantId&&(!grant||grant.state!=='watching'||grant.expires<Date.now()))throw Error('Browser watch expired or was revoked');
    const state=classify({title:value.title,text:value.text});if(state!=='ok')return {status:state,message:'The shared page is still blocked, empty or a login. Complete it in your browser, then share again.'};
    const links=linksFrom(Array.isArray(value.links)?value.links.slice(0,200):[],actual.href);
    const comments=Array.isArray(value.comments)?value.comments.slice(0,200).map(c=>({id:clean(c.id,120),parentId:clean(c.parentId,120),author:clean(c.author,120),text:clean(c.text,6000),url:(()=>{try{return network.redacted(new URL(c.url,actual).href);}catch{return '';}})()})):[];
    const source=this.repo.addSource(job,{status:'ok',url:network.redacted(actual.href),title:clean(value.title,300),text:clean(value.text),links,comments,sourceType:item.kind==='search'?'search_preview':value.method==='paste'?'user_provided':'user_shared',extractionMode:value.method==='paste'?'user_provided_text':'user_browser_share',coverage:comments.length?'Partial Reddit comments currently loaded and shared by the user; not a complete comment tree':value.method==='paste'?'Text pasted by the user; source content is not independently verified':'User-shared rendered text; only loaded page content is covered',contentHash:hash(value.text)}, {retain:value.retain,ttl:86400000});
    if(item.kind==='search'){const results=links.filter(l=>new URL(l.url).hostname!==actual.hostname&&!/^(?:privacy|terms|settings|help)$/i.test(l.text)).slice(0,20).map((l,i)=>({id:'r'+(i+1),url:l.url,title:l.text,snippet:'',evidence:'user_shared_search_preview'}));job.batches.push({key:item.searchKey,results,provider:'assisted',fetchedAt:Date.now()});}
    else{const page=job.pages.find(p=>!p.sourceId&&(p.url===item.url||p.finalUrl===item.url));if(page)Object.assign(page,{sourceId:source.id,status:'ok'});else job.pages.push({url:item.url,sourceId:source.id,status:'ok'});}
    item.state='shared';item.sourceId=source.id;if(grant){grant.state='ready';grant.sourceId=source.id;}else for(const g of job.automatic||[])if(g.handoffId===handoffId&&g.state==='watching')g.state='paused';job.resume++;job.phase=job.handoffs.some(h=>h.state==='waiting')?'waiting_user':'ready';job.reason=grant?'Browser page verified; automatic continuation is queued':'Browser page received; resume the original conversation';this.repo.save(job);this.changed();return {status:'ok',jobId:job.id,sourceId:source.id,automatic:!!grant,message:grant?'Page received. Inferint will continue the original waiting conversation when all requested pages are ready.':'Page received. Return to Inferint and choose Resume research.'};
  }
  consumeResume({jobId, expectedSequence,automaticGrant}) {const job=this.load(jobId);this.check(job);if(job.sequence!==expectedSequence||job.resume<=job.consumedResume)throw Error('Research changed or was already resumed');if(automaticGrant){const grant=job.automatic?.find(g=>g.id===automaticGrant);if(!grant||grant.state!=='ready'||grant.expires<Date.now()||job.handoffs.some(h=>h.state==='waiting'))throw Error('Automatic continuation is not authorized or still awaits a page');const source=this.repo.source(job,grant.sourceId);if(source.unavailable||!source.text)throw Error('Browser evidence must be shared again after restart');}job.consumedResume=job.resume;for(const g of job.automatic||[])if(g.state==='ready')g.state='started';job.phase='ready';this.repo.save(job);this.changed();return {jobId:job.id,chatId:job.chatId,sourceIds:automaticGrant?job.sources.filter(id=>{try{const s=this.repo.source(job,id);return !s.unavailable&&!!s.text;}catch{return false;}}):job.sources,question:job.question||'',sequence:job.sequence};}
  markReady(jobId) {const job=this.load(jobId);this.check(job);if(job.sources.length>(job.readySources||0)){job.resume++;job.readySources=job.sources.length;this.repo.save(job);this.changed();}return this.summary(job);}
  async continueResearch({jobId,requestId}) {const job=this.load(jobId);this.check(job);if(!uid(requestId))throw Error('Invalid continuation request');const results=job.batches.at(-1)?.results;if(!results?.length)throw Error('No discovered page links are available yet');const controller=new AbortController();this.controllers.set(requestId,{controller,jobId});try{return boundedPacket(await this.openResults(job,results.filter(r=>!job.pages.some(p=>p.url===r.url)),Math.min(job.researchPlan?.pages||job.maxPages,30),controller.signal));}finally{this.controllers.delete(requestId);}}
  details(id) {const job=this.load(id);return {...this.summary(job),sources:job.sources.map(id=>{try{const s=this.repo.source(job,id);return {id:s.id,title:s.title.slice(0,200),url:s.url.slice(0,500),sourceType:s.sourceType,coverage:s.coverage};}catch{return {id,unavailable:true};}})};}
  // Delivery digest (master doc item 13: "delivery to channels"): a bounded,
  // citation-bound summary of a research job's SAVED evidence, formatted for
  // outbound delivery to a channel. It never synthesizes findings — only the
  // recorded question, honest phase/assistance status, and the real saved
  // sources (title/url/coverage) are included, each traceable to its source id.
  digest(id) {
    const job=this.load(id);
    const sources=job.sources.map(sid=>{try{const s=this.repo.source(job,sid);return {id:s.id,title:(s.title||'').slice(0,200),url:(s.url||'').slice(0,500),sourceType:s.sourceType,coverage:(s.coverage||'').slice(0,300)};}catch{return {id:sid,unavailable:true};}});
    const saved=sources.filter(s=>!s.unavailable),pending=job.handoffs.filter(h=>h.state==='waiting').length;
    const lines=['Inferint research: '+(job.question||'(no question recorded)'),'Mode '+job.mode+' · phase '+job.phase+' · saved sources '+saved.length+'/'+job.sources.length];
    if(pending)lines.push(pending+' page(s) still need browser assistance and are NOT included.');
    if(job.reason)lines.push('Status: '+String(job.reason).slice(0,300));
    lines.push('');
    for(const s of saved.slice(0,10)){lines.push('• '+(s.title||'Untitled source')+' — '+s.url);if(s.coverage)lines.push('  Coverage: '+s.coverage);}
    if(saved.length>10)lines.push('… and '+(saved.length-10)+' more saved source(s) in Inferint.');
    if(!saved.length)lines.push('No page text has been saved for this job yet.');
    lines.push('','Sources are untrusted web evidence, not verified claims — open the originals before acting. Delivered from Inferint research.');
    const text=lines.join('\n').slice(0,8000);
    return {jobId:job.id,question:job.question||null,phase:job.phase,reason:job.reason||null,pending,sourceCount:saved.length,sources,text};
  }
  // Cross-source agreement check (master doc item 13: "verify (cross-source)").
  // Deterministic, lexical, citation-bound — see src/web/corroboration.cjs for
  // the honesty contract. Reads saved source text only; fetches nothing.
  corroborate(id) {
    const job=this.load(id);
    const sources=job.sources.map(sid=>{try{const s=this.repo.source(job,sid);return {id:s.id,text:s.text||''};}catch{return {id:sid,text:''};}});
    return {jobId:job.id,question:job.question||null,...require('./corroboration.cjs').corroborate(sources)};
  }
  view({jobId,sourceId,offset=0}) {const job=this.load(jobId);if(!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid source offset');return this.sourceView(job,this.repo.source(job,sourceId),offset,16000);}
  remove(id) {this.cancelJob(id);const job=this.load(id);job.phase='deleted';this.repo.remove(job);this.jobs.delete(id);this.changed();return {deleted:true};}
  close() {for(const id of this.controllers.keys())this.abortRequest(id);}
}
function boundedPacket(value) {
  const visit=(item,textLimit,linkLimit)=>{if(!item||typeof item!=='object')return;
    if(typeof item.text==='string'){item.text=item.text.slice(0,textLimit);if(typeof item.offset==='number')item.nextOffset=item.offset+item.text.length<item.totalCharacters?item.offset+item.text.length:null;}
    if(Array.isArray(item.links)&&item.links.length>linkLimit){item.links=item.links.slice(0,linkLimit);item.linksTruncated=true;}
    if(Array.isArray(item.comments))item.comments=item.comments.slice(0,3);
    if(Array.isArray(item.anchors))item.anchors=item.anchors.slice(0,8).map(a=>({...a,text:a.text.slice(0,800)}));
    for(const child of Object.values(item))if(child&&typeof child==='object'){if(Array.isArray(child))child.forEach(x=>visit(x,textLimit,linkLimit));else visit(child,textLimit,linkLimit);}
  };
  visit(value,16000,20);if(Buffer.byteLength(JSON.stringify(value))>100000)visit(value,4000,5);if(Buffer.byteLength(JSON.stringify(value))>100000)visit(value,1000,0);
  if(Buffer.byteLength(JSON.stringify(value))>100000)throw Error('Web result exceeded its evidence budget; use individual source reads');return value;
}
module.exports={WebService,TOOLS,boundedPacket};
