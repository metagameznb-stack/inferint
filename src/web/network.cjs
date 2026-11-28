'use strict';
const https = require('node:https'), http = require('node:http'), dns = require('node:dns/promises'), net = require('node:net'), zlib = require('node:zlib');
const {publicAddress} = require('../capabilities/http.cjs');
const sensitive = /^(?:access_token|token|api_?key|key|auth|authorization|password|secret|signature|sig|session|code)$/i;
function address(value) {
  if (typeof value !== 'string' || value.length > 4096) throw Error('Use a public HTTPS URL under 4096 characters');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname.startsWith('[') || net.isIP(url.hostname) || /(?:^|\.)(?:localhost|local|internal|invalid|test)$/.test(url.hostname)) throw Error('Only public HTTPS websites on port 443 are supported');
  url.hash = ''; return url;
}
function redacted(value) {const url = address(value); for (const key of [...url.searchParams.keys()]) if (sensitive.test(key)) url.searchParams.set(key, '[redacted]'); return url.href;}
async function resolve(url, lookup = dns.lookup) {
  let timer;
  try {
    const records = await Promise.race([lookup(url.hostname, {all: true, family: 4}), new Promise((_, reject) => {timer = setTimeout(() => reject(Error('DNS lookup timed out')), 3000);})]);
    if (!records.length || records.some(row => !publicAddress(row.address))) throw Error('Private or reserved network destinations are blocked');
    return records[0].address;
  } finally {clearTimeout(timer);}
}
async function request(value, {signal, headers = {}, maxBytes = 10 * 1024 ** 2, timeout = 30000, redirects = 5, lookup, transport = null, loopbackSearch = null} = {}) {
  const candidate=new URL(value),local=loopbackSearch&&candidate.protocol==='http:'&&candidate.hostname==='127.0.0.1'&&candidate.origin===loopbackSearch.origin&&candidate.pathname===loopbackSearch.pathname&&!candidate.username&&!candidate.password&&!candidate.hash;
  if(loopbackSearch&&!local)throw Error('Local search request differs from its reviewed endpoint');
  const end = Date.now()+timeout, visited = new Set(); let url = local?candidate:address(value), activeHeaders = {...headers};
  const send=transport||(local?http.request:https.request);if(local)redirects=0;
  for (let hop = 0; hop <= redirects; hop++) {
    signal?.throwIfAborted();
    if (visited.has(url.href)) throw Error('Redirect loop'); visited.add(url.href);
    const ip = local?'127.0.0.1':await resolve(url, lookup), remaining = end-Date.now(); if (remaining <= 0) throw Error('Page deadline reached');
    const response = await new Promise((resolveResult, reject) => {
      let settled = false, encoded = 0, decoded = 0, req, stream;
      const finish = (error, result) => {if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); if (error) {stream?.destroy(); req?.destroy(); reject(error);} else resolveResult(result);};
      const abort = () => finish(signal?.reason || Error('Web request cancelled'));
      const timer = setTimeout(() => finish(Error('Page deadline reached')), remaining);
      req = send(url, {method: 'GET', agent: false, rejectUnauthorized: true, servername: url.hostname,
        lookup: (_host, options, done) => done(null, options?.all ? [{address: ip, family: 4}] : ip, options?.all ? undefined : 4),
        headers: {'User-Agent': 'Inferint/0.23 (+public research; user-assisted browser access)', Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.8', 'Accept-Encoding': 'gzip, deflate, br', ...activeHeaders}}, res => {
        const status = res.statusCode, metadata = {url: url.href, status, headers: res.headers};
        if ([301,302,303,307,308].includes(status)) {res.resume(); if (!res.headers.location) {finish(Error('Redirect has no destination')); return;} finish(null, {...metadata, redirect: res.headers.location}); req.destroy(); return;}
        let decoder;
        const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
        if (encoding && !['gzip','deflate','br','identity'].includes(encoding)) {res.resume(); finish(Error('Unsupported page encoding')); return;}
        if (encoding === 'gzip') decoder = zlib.createGunzip();
        if (encoding === 'deflate') decoder = zlib.createInflate();
        if (encoding === 'br') decoder = zlib.createBrotliDecompress();
        res.on('data', part => {encoded += part.length; if (encoded > maxBytes) finish(Error('Encoded page exceeds its size limit'));});
        res.on('error', () => finish(Error('Page response failed'))); res.on('aborted', () => finish(Error('Page response interrupted')));
        stream = decoder ? res.pipe(decoder) : res; const chunks = [];
        stream.on('data', part => {decoded += part.length; if (decoded > maxBytes) return finish(Error('Decoded page exceeds its size limit')); chunks.push(part);});
        stream.on('error', () => finish(Error('Page decoding failed')));
        stream.on('end', () => finish(null, {...metadata, bytes: Buffer.concat(chunks), encodedBytes: encoded}));
      });
      req.on('error', () => finish(Error('Web connection failed'))); signal?.addEventListener('abort', abort, {once: true});
      if (signal?.aborted) abort(); else req.end();
    });
    if (!response.redirect) return response;
    if (hop === redirects) throw Error('Page exceeded its redirect limit');
    const next = address(new URL(response.redirect, url).href);
    if (next.origin !== url.origin) activeHeaders = {}; // Provider credentials never follow cross-origin redirects.
    url = next;
  }
  throw Error('Page redirect limit reached');
}
function robotsAllowed(text, url) {
  const groups = []; let agents = [], rules = [], sawRule = false;
  const push = () => {if (agents.length) groups.push({agents, rules}); agents = []; rules = []; sawRule = false;};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(), match = /^(user-agent|allow|disallow)\s*:\s*(.*)$/i.exec(line); if (!match) continue;
    if (match[1].toLowerCase() === 'user-agent') {if (sawRule) push(); agents.push(match[2].toLowerCase());}
    else if (agents.length) {sawRule = true; if (match[2]) rules.push({allow: match[1].toLowerCase() === 'allow', path: match[2]});}
  }
  push();
  const exact = groups.filter(g => g.agents.some(a => a !== '*' && 'inferint'.includes(a))), chosen = exact.length ? exact : groups.filter(g => g.agents.includes('*'));
  const path = new URL(url).pathname+new URL(url).search; let best = null;
  for (const rule of chosen.flatMap(g => g.rules)) {
    const end = rule.path.endsWith('$'), pattern = rule.path.replace(/\$$/, '').split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    if (new RegExp('^'+pattern+(end ? '$' : '')).test(path) && (!best || rule.path.length > best.path.length || rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}
module.exports = {address, redacted, resolve, request, robotsAllowed};
