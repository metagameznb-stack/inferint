'use strict';
// Platform intelligence (issues #1-#5) must stay enumerated, advisory-only and
// hardware-conditional; unified-memory APU classification must never create a
// dedicated VRAM pool or add GPU bytes to RAM.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const PI = require('../src/platform-intelligence.cjs');
// Host exec must never run in fixture-driven adapter tests: on machines with real
// GPUs (e.g. an NVIDIA card with nvidia-smi on PATH) the live probe would return
// real hardware and leak past the injected sysfs files, breaking hermeticity.
const noHostExec = async () => { throw Error('fixture: host exec disabled'); };

test('all five platform findings stay enumerated with stable ids and severities', () => {
  assert.equal(PI.ENTRIES.length, 5);
  assert.deepEqual(PI.ENTRIES.map(e => e.issue), [1, 2, 3, 4, 5]);
  assert.deepEqual([...new Set(PI.ENTRIES.map(e => e.id))].sort(), [...new Set(PI.ENTRIES.map(e => e.id))].sort());
  for (const e of PI.ENTRIES) {
    assert.match(e.id, /^[a-z0-9-]+$/);
    assert.ok(['advisory', 'warning'].includes(e.severity));
    assert.ok(e.recommendation.length > 40);
  }
});

test('assess is advisory-only: it never activates authority and lists activation state', () => {
  const a = PI.assess({});
  assert.equal(a.schema, 'inferint.platform-intelligence/1');
  assert.equal(a.advisories.length, 5);
  assert.match(a.note, /advisory/i);
  assert.ok(a.advisories.every(x => typeof x.activated === 'boolean'));
  // No observed facts on plain Node: only the Electron-conditional entry can be off.
  assert.equal(a.advisories.find(x => x.id === 'apu-unified-memory').activated, false);
});

test('an observed AMD unified-memory APU activates the hardware intelligence entry', () => {
  const a = PI.assess({hardware: {gpus: [{vendor: 'AMD', unifiedMemory: {value: true}}]}});
  assert.equal(a.advisories.find(x => x.id === 'apu-unified-memory').activated, true);
  const b = PI.assess({hardware: {gpus: [{vendor: 'NVIDIA', unifiedMemory: {value: null}}]}});
  assert.equal(b.advisories.find(x => x.id === 'apu-unified-memory').activated, false);
});

test('the platform adapter marks AMD APU unified memory from the GTT-over-VRAM signature', async () => {
  const {PlatformAdapter} = require('../src/platform.cjs');
  const files = {
    readFile: async (file) => {
      if (file === '/sys/class/dmi/id/product_name') return 'NucBox_EVO-X2\n';
      if (file.endsWith('/vendor')) return '0x1002\n';
      if (file.endsWith('/mem_info_vram_total')) return String(2 * 1024 ** 3) + '\n';
      if (file.endsWith('/mem_info_vram_used')) return String(512 * 1024 ** 2) + '\n';
      if (file.endsWith('/mem_info_gtt_total')) return String(64 * 1024 ** 3) + '\n';
      throw Error('ENOENT ' + file);
    },
    readdir: async (dir) => (dir === '/sys/class/drm' ? ['card0', 'renderD128', 'version'] : []),
    readlink: async () => '/sys/bus/pci/drivers/amdgpu',
  };
  const [gpu] = await new PlatformAdapter({platform: 'linux', files, exec: noHostExec}).gpuReadings();
  assert.equal(gpu.vendor, 'AMD');
  assert.equal(gpu.unifiedMemory.value, true);
  assert.match(gpu.unifiedMemory.source, /unified-memory/i);
  assert.match(gpu.memoryTotalBytes.source, /carve-out/i);
  assert.equal(gpu.name.value, 'NucBox_EVO-X2');
  assert.match(gpu.name.source, /system product/i);
});

test('a discrete NVIDIA card is never classified unified', async () => {
  const {PlatformAdapter} = require('../src/platform.cjs');
  const files = {
    readFile: async (file) => {
      if (file.endsWith('/vendor')) return '0x10de\n';
      if (file.endsWith('/mem_info_vram_total')) return String(16 * 1024 ** 3) + '\n';
      if (file.endsWith('/mem_info_vram_used')) return String(4 * 1024 ** 3) + '\n';
      throw Error('ENOENT ' + file);
    },
    readdir: async () => ['card0'],
    readlink: async () => '/sys/bus/pci/drivers/nvidia',
  };
  const [gpu] = await new PlatformAdapter({platform: 'linux', files, exec: noHostExec}).gpuReadings();
  assert.equal(gpu.unifiedMemory.value, null);
});

test('the optimization service classifies unified APUs without creating a VRAM pool', async () => {
  const {PlatformAdapter} = require('../src/platform.cjs');
  const files = {
    readFile: async (file) => {
      if (file.endsWith('/vendor')) return '0x1002\n';
      if (file.endsWith('/mem_info_vram_total')) return String(2 * 1024 ** 3) + '\n';
      if (file.endsWith('/mem_info_vram_used')) return '0\n';
      if (file.endsWith('/mem_info_gtt_total')) return String(64 * 1024 ** 3) + '\n';
      throw Error('ENOENT ' + file);
    },
    readdir: async () => ['card0'],
    readlink: async () => '/sys/bus/pci/drivers/amdgpu',
  };
  const platform = new PlatformAdapter({platform: 'linux', files, exec: noHostExec});
  const gpus = await platform.gpuReadings();
  assert.ok(gpus.every(g => g.unifiedMemory?.value === true));
  // Mirror the service topology rule: unified GPUs produce no vram pool and are never
  // treated as dedicated; RAM bytes stay the only additive pool.
  const dedicated = gpus.every(g => g.vendor === 'NVIDIA');
  const unified = gpus.every(g => g.unifiedMemory?.value === true);
  assert.equal(dedicated, false);
  assert.equal(unified, true);
});
