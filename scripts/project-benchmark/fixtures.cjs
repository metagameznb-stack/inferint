"use strict";
// Project-owned tasks. Reference patches and holdouts are never copied into the
// model's workspace. The split is fixed before pilot/model runs, not by outcome.
const cases = [];
function js(
  id,
  category,
  objective,
  initial,
  reference,
  publicCheck,
  holdout,
  sample,
  expected,
  options = {},
) {
  cases.push({
    id,
    language: Object.keys(initial).some((p) => p.endsWith(".ts"))
      ? "typescript"
      : "javascript",
    category,
    objective,
    initial,
    reference,
    publicCheck,
    holdout,
    sample,
    expected,
    ...options,
  });
}
function py(
  id,
  category,
  objective,
  initial,
  reference,
  publicCheck,
  holdout,
  sample,
  expected,
  options = {},
) {
  cases.push({
    id,
    language: "python",
    category,
    objective,
    initial,
    reference,
    publicCheck,
    holdout,
    sample,
    expected,
    ...options,
  });
}
js(
  "01-clamp",
  "defect",
  "Fix clamp.cjs: clamp a number to the inclusive [low, high] interval; in-range values stay unchanged.",
  { "clamp.cjs": "module.exports=(n,low,high)=>Math.max(n,high);\n" },
  {
    "clamp.cjs":
      "module.exports=(n,low,high)=>Math.min(high,Math.max(low,n));\n",
  },
  "assert.equal(load('clamp.cjs')(-2,0,10),0); assert.equal(load('clamp.cjs')(4,0,10),4);",
  "for(const [n,l,h,e] of [[20,0,10,10],[-10,-5,-1,-5],[0,0,0,0],[1.5,1,2,1.5]])assert.equal(load('clamp.cjs')(n,l,h),e);",
  "load('clamp.cjs')(-2,0,10)",
  "0",
);
js(
  "02-unique",
  "feature",
  "Implement unique.cjs: remove duplicate primitive values, preserving first-occurrence order. Return a fresh array without mutating the input.",
  { "unique.cjs": "module.exports=items=>items;\n" },
  { "unique.cjs": "module.exports=items=>[...new Set(items)];\n" },
  "assert.deepEqual(load('unique.cjs')([2,1,2]),[2,1]);",
  "const f=load('unique.cjs'),a=['b','a','b','c'];assert.deepEqual(f(a),['b','a','c']);assert.deepEqual(a,['b','a','b','c']);assert.notEqual(f(a),a);assert.deepEqual(f([]),[]);",
  "load('unique.cjs')([2,1,2])",
  "[2,1]",
);
js(
  "03-pages",
  "incomplete-spec",
  "Implement page.cjs: return a page slice using zero-based page numbers and a positive page size; the final page may be shorter and pages beyond the end return []. Do not mutate items.",
  { "page.cjs": "module.exports=(items,page,size)=>items.slice(page,size);\n" },
  {
    "page.cjs":
      "module.exports=(items,page,size)=>items.slice(page*size,(page+1)*size);\n",
  },
  "assert.deepEqual(load('page.cjs')([0,1,2,3,4],1,2),[2,3]);",
  "const f=load('page.cjs'),a=[0,1,2,3,4];assert.deepEqual(f(a,0,2),[0,1]);assert.deepEqual(f(a,2,2),[4]);assert.deepEqual(f(a,3,2),[]);assert.equal(a.length,5);",
  "load('page.cjs')([0,1,2,3,4],1,2)",
  "[2,3]",
  {
    clarification: {
      request: "Add pagination to page.cjs.",
      question: "Should page numbers start at zero or one?",
      answer:
        "Use zero-based page numbers, positive sizes, a partial final page and [] past the end.",
    },
  },
);
js(
  "04-options",
  "defect",
  "Fix options.cjs: merge defaults with overrides, preserving explicit false, 0 and empty string. Undefined overrides fall back to the default; unknown override keys are retained.",
  {
    "options.cjs":
      "module.exports=(defaults,overrides)=>Object.fromEntries(Object.keys(defaults).map(k=>[k,overrides[k]||defaults[k]]));\n",
  },
  {
    "options.cjs":
      "module.exports=(d,o)=>({...d,...Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined))});\n",
  },
  "assert.deepEqual(load('options.cjs')({enabled:true,n:4},{enabled:false,n:0}),{enabled:false,n:0});",
  "assert.deepEqual(load('options.cjs')({s:'x',n:7},{s:'',n:undefined,extra:2}),{s:'',n:7,extra:2});",
  "load('options.cjs')({enabled:true},{enabled:false})",
  '{"enabled":false}',
);
js(
  "05-price-callers",
  "multi-file",
  "Change pricing to a shared exported RATE=0.2 in rate.cjs. Both api.cjs and cli.cjs total(net) must use RATE and return net*(1+RATE). Update README.md to state 20% tax. Preserve both public total exports.",
  {
    "rate.cjs": "exports.RATE=0.1;\n",
    "api.cjs": "exports.total=n=>n*1.1;\n",
    "cli.cjs": "exports.total=n=>n*1.1;\n",
    "README.md": "Tax is 10%.\n",
  },
  {
    "rate.cjs": "exports.RATE=0.2;\n",
    "api.cjs":
      "const {RATE}=require('./rate.cjs'); exports.total=n=>n*(1+RATE);\n",
    "cli.cjs":
      "const {RATE}=require('./rate.cjs'); exports.total=n=>n*(1+RATE);\n",
    "README.md": "Tax is 20%.\n",
  },
  "assert.equal(load('api.cjs').total(100),120); assert.equal(load('cli.cjs').total(100),120);",
  "assert.equal(load('rate.cjs').RATE,.2);for(const p of ['api.cjs','cli.cjs']){assert.equal(load(p).total(0),0);assert.equal(load(p).total(50),60);assert.match(require('fs').readFileSync(p,'utf8'),/RATE/);}assert.match(require('fs').readFileSync('README.md','utf8'),/20%/);",
  "({api:load('api.cjs').total(100),cli:load('cli.cjs').total(100)})",
  '{"api":120,"cli":120}',
);
js(
  "06-ts-normalize",
  "feature",
  "Implement normalize.ts name(value: string | null | undefined): string. Trim names; return Guest for null, undefined or whitespace-only input. Keep its named export and TypeScript types.",
  {
    "normalize.ts":
      "export function name(value: string | null | undefined): string { return String(value); }\n",
  },
  {
    "normalize.ts":
      "export function name(value: string | null | undefined): string { return value?.trim() || 'Guest'; }\n",
  },
  "assert.equal(load('normalize.ts').name(' Ada '),'Ada');assert.equal(load('normalize.ts').name(null),'Guest');",
  "for(const v of [undefined,'','   '])assert.equal(load('normalize.ts').name(v),'Guest');assert.equal(load('normalize.ts').name('A B'),'A B');",
  "load('normalize.ts').name(null)",
  '"Guest"',
);
js(
  "07-ts-order",
  "defect",
  "Fix order.ts sortRows: return a fresh array sorted by ascending score, then ascending name using localeCompare for tied scores. Do not mutate rows.",
  {
    "order.ts":
      "export function sortRows(rows: {score:number;name:string}[]) { return rows.sort((a,b)=>b.score-a.score); }\n",
  },
  {
    "order.ts":
      "export function sortRows(rows: {score:number;name:string}[]) { return [...rows].sort((a,b)=>a.score-b.score || a.name.localeCompare(b.name)); }\n",
  },
  "assert.deepEqual(load('order.ts').sortRows([{score:2,name:'B'},{score:1,name:'A'}]).map(x=>x.name),['A','B']);",
  "const a=[{score:2,name:'Z'},{score:2,name:'A'},{score:-1,name:'B'}],s=load('order.ts').sortRows(a);assert.deepEqual(s.map(x=>x.name),['B','A','Z']);assert.equal(a[0].name,'Z');assert.notEqual(s,a);",
  "load('order.ts').sortRows([{score:2,name:'B'},{score:1,name:'A'}]).map(x=>x.name)",
  '["A","B"]',
);
js(
  "08-test-vectors",
  "test-repair",
  "The leap.cjs implementation is correct. Repair cases.json so its leap-year vectors have correct expected values, retaining every existing year and adding 2000=true. Do not change leap.cjs or weaken check.cjs.",
  {
    "leap.cjs": "module.exports=y=>y%4===0&&(y%100!==0||y%400===0);\n",
    "cases.json": "[[1900,true],[2024,true],[2023,false]]\n",
  },
  { "cases.json": "[[1900,false],[2024,true],[2023,false],[2000,true]]\n" },
  "for(const [y,e] of load('cases.json'))assert.equal(load('leap.cjs')(y),e);assert.equal(load('cases.json').find(x=>x[0]===2000)?.[1],true);",
  "const c=load('cases.json');for(const [y,e] of [[1900,false],[2024,true],[2023,false],[2000,true]])assert.equal(c.find(x=>x[0]===y)?.[1],e);assert.equal(new Set(c.map(x=>x[0])).size,c.length);",
  "load('cases.json').find(x=>x[0]===1900)[1]",
  "false",
);
js(
  "09-save-state",
  "persistence",
  "Fix state.cjs save(path,value) and read(path): persist JSON and read the stored object, including Unicode and false/0. Do not keep state solely in memory. Preserve the two exports.",
  { "state.cjs": "exports.save=(p,v)=>{};exports.read=p=>({});\n" },
  {
    "state.cjs":
      "const fs=require('node:fs');exports.save=(p,v)=>fs.writeFileSync(p,JSON.stringify(v));exports.read=p=>JSON.parse(fs.readFileSync(p,'utf8'));\n",
  },
  "const fs=require('fs'),os=require('os'),p=require('path').join(os.tmpdir(),'m6-'+require('crypto').randomUUID());try{load('state.cjs').save(p,{x:42});assert.deepEqual(load('state.cjs').read(p),{x:42});}finally{fs.rmSync(p,{force:true});}",
  "const fs=require('fs'),p=require('path').join(require('os').tmpdir(),'m6-'+require('crypto').randomUUID());try{const x={name:'café',enabled:false,n:0};load('state.cjs').save(p,x);const out=require('child_process').execFileSync(process.execPath,['-e',`process.stdout.write(JSON.stringify(require(${JSON.stringify(require('path').resolve('state.cjs'))}).read(${JSON.stringify(p)})))`],{encoding:'utf8'});assert.deepEqual(JSON.parse(out),x);}finally{fs.rmSync(p,{force:true});}",
  "(()=>{const fs=require('fs'),p=require('path').join(require('os').tmpdir(),'m6-'+require('crypto').randomUUID());try{load('state.cjs').save(p,{x:42});return load('state.cjs').read(p);}finally{fs.rmSync(p,{force:true});}})()",
  '{"x":42}',
);
js(
  "10-http-routing",
  "workflow",
  'Fix handler.cjs to export a Node HTTP request handler: GET /health returns status 200 and JSON {ok:true}; any other path returns status 404 and JSON {error:"not found"}. Use application/json content type.',
  { "handler.cjs": "module.exports=(q,r)=>r.end('missing');\n" },
  {
    "handler.cjs":
      "module.exports=(q,r)=>{r.setHeader('Content-Type','application/json');r.statusCode=q.url==='/health'?200:404;r.end(JSON.stringify(q.url==='/health'?{ok:true}:{error:'not found'}));};\n",
  },
  "const r={headers:{},setHeader(k,v){this.headers[k]=v;},end(v){this.body=v;}};load('handler.cjs')({url:'/health',method:'GET'},r);assert.equal(r.statusCode,200);assert.deepEqual(JSON.parse(r.body),{ok:true});",
  "const r={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},end(v){this.body=v;}};load('handler.cjs')({url:'/missing',method:'GET'},r);assert.equal(r.statusCode,404);assert.deepEqual(JSON.parse(r.body),{error:'not found'});assert.ok(r.headers['content-type'].startsWith('application/json'));",
  "(()=>{const r={setHeader(){},end(v){this.body=v;}};load('handler.cjs')({url:'/health',method:'GET'},r);return {status:r.statusCode,body:JSON.parse(r.body)};})()",
  '{"status":200,"body":{"ok":true}}',
);
py(
  "11-money",
  "defect",
  "Fix money.py cents(text): parse decimal money strings exactly with Decimal, multiply by 100 and round half up to integer cents. Support negative values.",
  { "money.py": "def cents(text):\n    return int(float(text) * 100)\n" },
  {
    "money.py":
      "from decimal import Decimal, ROUND_HALF_UP\ndef cents(text):\n    return int((Decimal(text)*100).quantize(Decimal('1'), rounding=ROUND_HALF_UP))\n",
  },
  "from money import cents\nassert cents('1.005') == 101\n",
  "from money import cents\nassert cents('-1.005') == -101\nassert cents('0.29') == 29\nassert cents('12') == 1200\n",
  "__import__('money').cents('1.005')",
  "101",
);
py(
  "12-words",
  "feature",
  "Implement words.py words(text): return non-empty whitespace-separated tokens, handling tabs/newlines and an empty or whitespace-only input.",
  { "words.py": "def words(text):\n    return text.split(' ')\n" },
  { "words.py": "def words(text):\n    return text.split()\n" },
  "from words import words\nassert words('a  b\\tc') == ['a','b','c']\n",
  "from words import words\nassert words('') == []\nassert words(' \\n\\t ') == []\nassert words(' a\\nb ') == ['a','b']\n",
  "__import__('words').words('a  b\\tc')",
  '["a","b","c"]',
);
py(
  "13-merge",
  "defect",
  "Fix merge.py merge(defaults,overrides): preserve explicit false, 0 and empty string. Only None overrides fall back to the default. Retain unknown keys; do not mutate either dictionary.",
  {
    "merge.py":
      "def merge(defaults, overrides):\n    return {k: overrides.get(k) or v for k,v in defaults.items()}\n",
  },
  {
    "merge.py":
      "def merge(defaults, overrides):\n    return {**defaults, **{k:v for k,v in overrides.items() if v is not None}}\n",
  },
  "from merge import merge\nassert merge({'ok':True,'n':7},{'ok':False,'n':0}) == {'ok':False,'n':0}\n",
  "from merge import merge\na={'s':'x','n':7}; b={'s':'','n':None,'extra':3}\nassert merge(a,b)=={'s':'','n':7,'extra':3}\nassert a=={'s':'x','n':7} and b['n'] is None\n",
  "__import__('merge').merge({'ok':True},{'ok':False})",
  '{"ok":false}',
);
py(
  "14-status-callers",
  "multi-file",
  "Change shared READY constant in status.py from ready to available. Update both api.py and cli.py status() consumers to import READY rather than duplicated literals. Update README.md to describe available.",
  {
    "status.py": "READY='ready'\n",
    "api.py": "def status():\n    return 'ready'\n",
    "cli.py": "def status():\n    return 'ready'\n",
    "README.md": "Status is ready.\n",
  },
  {
    "status.py": "READY='available'\n",
    "api.py": "from status import READY\ndef status():\n    return READY\n",
    "cli.py": "from status import READY\ndef status():\n    return READY\n",
    "README.md": "Status is available.\n",
  },
  "import api,cli\nassert api.status()==cli.status()=='available'\n",
  "import api,cli,status\nfrom pathlib import Path\nassert status.READY=='available'\nfor p in ['api.py','cli.py']: assert 'READY' in Path(p).read_text()\nassert 'available' in Path('README.md').read_text()\n",
  "{'api':__import__('api').status(),'cli':__import__('cli').status()}",
  '{"api":"available","cli":"available"}',
);
py(
  "15-range",
  "defect",
  "Fix span.py span(start,stop): return ascending integers from start inclusive to stop exclusive. If stop <= start return [].",
  {
    "span.py":
      "def span(start, stop):\n    return list(range(start, stop+1))\n",
  },
  {
    "span.py": "def span(start, stop):\n    return list(range(start, stop))\n",
  },
  "from span import span\nassert span(2,4)==[2,3]\n",
  "from span import span\nassert span(0,0)==[]\nassert span(3,1)==[]\nassert span(-2,1)==[-2,-1,0]\n",
  "__import__('span').span(2,4)",
  "[2,3]",
);
py(
  "16-utc",
  "compatibility",
  "Fix clock.py parse_utc(text): parse ISO timestamps ending in Z as timezone-aware UTC datetimes, including fractional seconds. Preserve the named export.",
  {
    "clock.py":
      "from datetime import datetime\ndef parse_utc(text):\n    return datetime.fromisoformat(text.rstrip('Z'))\n",
  },
  {
    "clock.py":
      "from datetime import datetime\ndef parse_utc(text):\n    return datetime.fromisoformat(text.replace('Z','+00:00'))\n",
  },
  "from clock import parse_utc\nfrom datetime import timezone\nassert parse_utc('2024-01-01T00:00:00Z').tzinfo==timezone.utc\n",
  "from clock import parse_utc\nfrom datetime import timezone\nd=parse_utc('2024-05-01T12:30:01.125Z')\nassert d.microsecond==125000 and d.tzinfo==timezone.utc\nassert d.hour==12\n",
  "__import__('clock').parse_utc('2024-01-01T00:00:00Z').isoformat()",
  '"2024-01-01T00:00:00+00:00"',
);
js(
  "17-ts-cache",
  "feature",
  "Fix cache.ts memo(fn): return a function caching each string key, including false, 0 and empty-string results. Invoke fn once per distinct key; preserve generic result typing.",
  {
    "cache.ts":
      "export function memo<T>(fn:(key:string)=>T) { const c:Record<string,T>={}; return (key:string)=>c[key] || (c[key]=fn(key)); }\n",
  },
  {
    "cache.ts":
      "export function memo<T>(fn:(key:string)=>T) { const c=new Map<string,T>(); return (key:string)=>{if(!c.has(key))c.set(key,fn(key));return c.get(key) as T;}; }\n",
  },
  "let n=0;const f=load('cache.ts').memo(()=>{n++;return 0;});assert.equal(f('x'),0);f('x');assert.equal(n,1);",
  "for(const val of [false,'',0]){let n=0;const f=load('cache.ts').memo(()=>{n++;return val;});assert.equal(f('__proto__'),val);f('__proto__');f('second');assert.equal(n,2);}",
  "(()=>{let n=0;const f=load('cache.ts').memo(()=>{n++;return 0;});f('x');f('x');return n;})()",
  "1",
);
js(
  "18-suffix",
  "defect",
  "Fix suffix.cjs removeTxt(path): remove a .txt suffix only at the end, case-insensitively; preserve other .txt occurrences and non-txt paths.",
  { "suffix.cjs": "module.exports=p=>p.replace('.txt','');\n" },
  { "suffix.cjs": "module.exports=p=>p.replace(/[.]txt$/i,'');\n" },
  "assert.equal(load('suffix.cjs')('a.TXT'),'a');assert.equal(load('suffix.cjs')('a.txt.bak'),'a.txt.bak');",
  "const f=load('suffix.cjs');assert.equal(f('dir.txt/a.txt'),'dir.txt/a');assert.equal(f('README'),'README');assert.equal(f('notxt'),'notxt');assert.equal(f(''),'');",
  "load('suffix.cjs')('a.TXT')",
  '"a"',
);
py(
  "19-json-store",
  "persistence",
  "Fix store.py save(path,value) and read(path): write/read UTF-8 JSON so a fresh Python process can recover objects including Unicode, False and 0. Preserve both functions.",
  {
    "store.py":
      "def save(path,value):\n    pass\ndef read(path):\n    return {}\n",
  },
  {
    "store.py":
      "import json\nfrom pathlib import Path\ndef save(path,value):\n    Path(path).write_text(json.dumps(value,ensure_ascii=False),encoding='utf-8')\ndef read(path):\n    return json.loads(Path(path).read_text(encoding='utf-8'))\n",
  },
  "import store,tempfile\nfrom pathlib import Path\nwith tempfile.TemporaryDirectory() as d:\n p=Path(d)/'s.json';store.save(p,{'x':42});assert store.read(p)=={'x':42}\n",
  "import store,tempfile,subprocess,sys,json\nfrom pathlib import Path\nwith tempfile.TemporaryDirectory() as d:\n p=Path(d)/'s.json';x={'name':'café','ok':False,'n':0};store.save(p,x)\n out=subprocess.check_output([sys.executable,'-c','import store,json,sys;print(json.dumps(store.read(sys.argv[1])))',str(p)],text=True)\n assert json.loads(out)==x\n",
  "(lambda s: s.read(s._bench_path))(__import__('store'))",
  '{"x":42}',
  {
    pythonSetup:
      "import tempfile\nfrom pathlib import Path\nimport store\n_bench_temp=tempfile.TemporaryDirectory()\nstore._bench_path=Path(_bench_temp.name)/'state.json'\nstore.save(store._bench_path,{'x':42})\n",
  },
);
js(
  "20-sort-choice",
  "incomplete-spec",
  "Implement ranking.cjs rank(values): return a fresh numeric array sorted descending, retaining duplicates, without mutating values.",
  { "ranking.cjs": "module.exports=values=>values.sort();\n" },
  { "ranking.cjs": "module.exports=values=>[...values].sort((a,b)=>b-a);\n" },
  "assert.deepEqual(load('ranking.cjs')([2,10,1]),[10,2,1]);",
  "const a=[-2,0,-2,3];assert.deepEqual(load('ranking.cjs')(a),[3,0,-2,-2]);assert.deepEqual(a,[-2,0,-2,3]);assert.deepEqual(load('ranking.cjs')([]),[]);",
  "load('ranking.cjs')([2,10,1])",
  "[10,2,1]",
  {
    clarification: {
      request: "Add sorting to ranking.cjs.",
      question: "Should the numeric order be ascending or descending?",
      answer:
        "Sort numeric values descending, preserve duplicates and return a fresh array without changing the input.",
    },
  },
);
for (const [i, c] of cases.entries()) {
  c.split = i >= 15 ? "heldout" : "development";
  c.allowed = Object.keys(c.reference);
}
const jsPrelude =
  "const assert=require('node:assert/strict'),load=p=>require(require('node:path').resolve(process.cwd(),p));\n";
const pyPrelude = "import sys,os\nsys.path.insert(0,os.getcwd())\n";
function verifier(c, privateCheck = false) {
  return (
    (c.language === "python" ? pyPrelude : jsPrelude) +
    (privateCheck ? c.holdout : c.publicCheck) +
    (c.language === "python"
      ? "\nprint('M6_CHECK_OK')\n"
      : "\nconsole.log('M6_CHECK_OK');\n")
  );
}
function workflow(c, port) {
  if (c.language === "python")
    return (
      pyPrelude +
      "import json\nfrom http.server import BaseHTTPRequestHandler,HTTPServer\n" +
      (c.pythonSetup || "") +
      `class Handler(BaseHTTPRequestHandler):\n def do_GET(self):\n  try:\n   value=${c.sample}\n   body=json.dumps(value,ensure_ascii=False,separators=(',',':')).encode('utf-8')\n   self.send_response(200);self.end_headers();self.wfile.write(body)\n  except Exception:\n   self.send_response(500);self.end_headers()\n def log_message(self,*args): pass\nHTTPServer(('127.0.0.1',${port}),Handler).serve_forever()\n`
    );
  return (
    jsPrelude +
    `require('node:http').createServer((q,r)=>{try{r.end(JSON.stringify(${c.sample}));}catch(e){r.statusCode=500;r.end('workflow failed');}}).listen(${port},'127.0.0.1');\n`
  );
}
module.exports = { cases, verifier, workflow };
