'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), version = require('../package.json').version;
async function hash(file) {const h = crypto.createHash('sha256'); for await (const chunk of fs.createReadStream(file)) h.update(chunk); return h.digest('hex');}
async function main() {
  const staged = path.join(root, '.cache/release-' + version), resources = path.join(root, 'dist-' + version, 'win-unpacked/resources');
  const inventory = JSON.parse(fs.readFileSync(path.join(staged, 'resource-inventory.json')));
  const sprites = require('./sprite-release.cjs');
  // Rebuild the required starter list from source so an omitted inventory cannot
  // turn missing avatar files into a passing resource qualification.
  const starterPins = await sprites.verifyStarterResources(root, resources);
  sprites.assertStarterInventory(inventory, starterPins);
  const spec = require('../src/memory/qwen-model.json');
  const files = inventory.files.map(p => ({...p, file: p.bundle + '/' + p.file}));
  files.push({file: 'embeddings/qwen3/' + spec.modelFile, sha256: spec.modelSha256, bytes: spec.modelBytes});
  for (const p of spec.cpuFiles) files.push({file: 'embeddings/qwen3/cpu/' + p.name, sha256: p.sha256, bytes: p.bytes});
  const mismatches = [];
  for (const p of files) {
    const file = path.resolve(resources, p.file);
    if (!file.startsWith(resources + path.sep)) throw Error('Resource inventory escapes package');
    try {if (fs.statSync(file).size !== p.bytes || await hash(file) !== p.sha256) mismatches.push(p.file);} catch {mismatches.push(p.file);}
  }
  for (const kind of ['vision', 'speech']) {
    const input = path.join(staged, kind + '-bundle.json'), output = path.join(resources, kind, 'bundle.json');
    if (await hash(input) !== await hash(output)) mismatches.push(kind + '/bundle.json');
    require('../src/native/bundle.cjs').resolveBundle(JSON.parse(fs.readFileSync(output)), output);
  }
  if (await hash(path.join(root, '.cache/motion/bundle.json')) !== await hash(path.join(resources, 'motion/bundle.json'))) mismatches.push('motion/bundle.json');
  const result = {version, passed: !mismatches.length, files: files.length, bytes: files.reduce((n, p) => n + p.bytes, 0), embeddingPinsIncluded: true, spriteStarterPinsIncluded:true, spriteStarterFiles:starterPins.length, relocatableManifests: true, mismatches};
  fs.writeFileSync(path.join(root, 'docs/qualification-' + version, 'resource-integrity.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result)); if (!result.passed) process.exitCode = 1;
}
main().catch(error => {console.error(error); process.exitCode = 1;});
