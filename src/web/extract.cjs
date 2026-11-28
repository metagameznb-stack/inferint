'use strict';
const {parseHTML} = require('linkedom'), {Readability} = require('@mozilla/readability');
const {address, redacted} = require('./network.cjs');
const clean = (value, max = 2000000) => String(value || '').replace(/\r/g, '').replace(/[\t\f\v ]+/g, ' ').replace(/\n[ ]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
function linksFrom(nodes, base) {
  const links = [], seen = new Set();
  for (const node of nodes) {
    try {const url = address(new URL(node.href ?? node.getAttribute('href'), base).href); if (seen.has(url.href)) continue; seen.add(url.href); const title = clean(node.text ?? node.textContent, 240); if (title) links.push({id: 'l'+(links.length+1), url: redacted(url.href), text: title});} catch {}
    if (links.length === 200) break;
  }
  return links;
}
function classify({title = '', text = '', status = 200, headers = {}}) {
  const preview = (title+'\n'+text.slice(0, 16000)).toLowerCase();
  if (headers['cf-mitigated'] === 'challenge' || /^(?:just a moment|attention required|checking your browser|verify you are human)/i.test(title.trim()) || (text.length < 16000 && /^(?:please )?(?:verify (?:that )?you(?:'re| are) human|performing security verification|checking if the site connection is secure|enable javascript and cookies to continue|security verification required)/i.test(text.trim()))) return 'challenge_required';
  if (status === 429) return 'rate_limited';
  if (status === 401 || (text.length < 1800 && /(?:sign in|log in|subscribe) to (?:continue|view|read)|you need to log in|subscription required/.test(preview))) return 'login_required';
  if ([404,410].includes(status)) return 'content_removed';
  if ([401,403,451].includes(status)) return 'access_denied';
  if (status >= 400) return 'network_error';
  if (text.length < 3000 && /(?:^|notice:\s*)(?:this page displays a fallback|.*interactive scripts did not run)|^please enable javascript|^javascript is (?:disabled|required)/i.test(text.trim())) return 'javascript_required';
  if (text.length < 100 && /enable javascript|javascript is (?:disabled|required)|please turn on javascript/.test(preview)) return 'javascript_required';
  return text.length ? 'ok' : 'empty';
}
function extract({html, url, contentType = 'text/html', status = 200, headers = {}}) {
  if (typeof html !== 'string' || Buffer.byteLength(html) > 10*1024**2) throw Error('Page exceeds parser limit');
  if (!/^(?:text\/(?:html|plain|markdown)|application\/xhtml\+xml)\b/i.test(contentType)) return {status: 'unsupported_type', title: '', text: '', links: [], coverage: 'No page text extracted'};
  if (!/html/i.test(contentType)) {const text = clean(html); return {status: classify({text, status, headers}), title: new URL(url).hostname, text, links: [], extractionMode: 'plain_text', coverage: Buffer.byteLength(text) < Buffer.byteLength(html) ? 'Text truncated to extraction budget' : 'Fetched text document'};}
  const {document} = parseHTML(html);
  if (document.querySelectorAll('*').length > 100000) throw Error('Page exceeds DOM element limit');
  const title = clean(document.querySelector('title')?.textContent, 300), links = linksFrom(document.querySelectorAll('a[href]'), url);
  for (const node of document.querySelectorAll('script,style,noscript,template,svg,canvas,iframe,object,embed,form,input,textarea,select,[hidden],[aria-hidden="true"]')) node.remove();
  const base = document.createElement('base'); base.setAttribute('href', url); document.head?.prepend(base);
  const primary=['main','[role="main"]','[itemprop="articleBody"]','.main-content','#main-content','article','#content'].map(selector=>document.querySelector(selector)).find(node=>node&&clean(node.textContent).length>200);
  let article;
  try {const candidate=document.cloneNode(true);if(primary&&candidate.body)candidate.body.replaceChildren(primary.cloneNode(true));article = new Readability(candidate, {maxElemsToParse: 100000, charThreshold: 100, disableJSONLD: true}).parse();} catch {}
  if(article&&primary&&clean(primary.textContent).length>1000&&clean(article.textContent).length<300)article=null;
  const root = article?.content ? parseHTML('<html><body>'+article.content+'</body></html>').document.body : primary || document.querySelector('main,article,[role="main"]') || document.querySelector('body') || document.body || document.documentElement;
  for (const block of root.querySelectorAll('p,div,section,article,li,h1,h2,h3,h4,h5,h6,pre,blockquote,tr,br')) block.appendChild(document.createTextNode('\n'));
  const text = clean(root.textContent), actualTitle = clean(primary?.querySelector('h1')?.textContent || article?.title || title, 300);
  return {status: classify({title: actualTitle, text, status, headers}), title: actualTitle, text, links, excerpt: clean(article?.excerpt, 400), author: clean(article?.byline, 200), extractionMode: article ? 'reader_article' : 'static_document', coverage: 'Fetched HTML text; JavaScript content, frames and unloaded comments may be absent', truncated: text.length >= 2000000};
}
module.exports = {extract, classify, clean, linksFrom};
