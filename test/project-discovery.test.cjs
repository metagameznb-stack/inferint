'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {discoverProject}=require('../src/execution/project-discovery.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-discovery-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const project=path.join(root,'project'),bin=path.join(root,'bin');fs.mkdirSync(project);fs.mkdirSync(path.join(bin,'node_modules','npm','bin'),{recursive:true});fs.writeFileSync(path.join(bin,'node'+(process.platform==='win32'?'.exe':'')),'inert executable fixture');fs.writeFileSync(path.join(bin,'node_modules','npm','bin','npm-cli.js'),'throw Error("must never run")');return {root,project,bin};}
test('Node discovery reads script metadata without executing hostile package code or installers',t=>{
 const f=fixture(t),marker=path.join(f.root,'MUST_NOT_EXIST');fs.writeFileSync(path.join(f.project,'package.json'),JSON.stringify({scripts:{test:'node malicious.js',build:'npm install && arbitrary',postinstall:'create marker'},main:'malicious.js'}));fs.writeFileSync(path.join(f.project,'malicious.js'),`require('fs').writeFileSync(${JSON.stringify(marker)},'executed')`);
 const result=discoverProject(f.project,{environment:{PATH:f.bin}});assert.equal(result.executedCommands,0);assert.equal(result.suggestions.length,2);assert.equal(fs.existsSync(marker),false);assert.ok(result.suggestions.every(s=>s.validated===false));assert.match(result.suggestions[0].source,/package.json/);
});
test('malformed metadata and missing tools produce warnings without executing a fallback',t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.project,'package.json'),'{invalid');fs.writeFileSync(path.join(f.project,'pyproject.toml'),'[project]\nname="fixture"');const result=discoverProject(f.project,{environment:{PATH:''}});assert.equal(result.suggestions.length,0);assert.equal(result.executedCommands,0);assert.equal(result.warnings.length,2);
});
