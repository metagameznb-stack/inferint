'use strict';
// UA-T04 stage 4c-3: capacity/advisory verdicts. GPU = fits free VRAM and is
// responsive; CPU = RAM fallback, viable but slower; none = neither fits.
// Unknown capacity is never assumed to fit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assess } = require('../src/sprite/capacity.cjs');

const GB = 1024 ** 3;
const hw = (ramGB, devices) => ({
  ramAvailableBytes: ramGB * GB,
  ramTotalBytes: 64 * GB,
  devices: devices.map(([id, name, freeGB]) => ({
    id,
    name,
    freeBytes: freeGB * GB,
    totalBytes: 16 * GB,
  })),
});

test('specialist fits free VRAM -> gpu verdict, responsive recommendation', () => {
  const r = assess({
    hardware: hw(32, [['Vulkan0', 'RTX 5070 Ti', 8]]),
    requirement: { ramBytes: 4 * GB, vramBytes: 6 * GB },
  });
  assert.equal(r.verdict, 'gpu');
  assert.equal(r.gpu.id, 'Vulkan0');
  assert.match(r.recommendation, /GPU/i);
  assert.equal(r.cpuViable, true);
});

test('no GPU room but RAM fits -> cpu verdict (fallback, slower)', () => {
  const r = assess({
    hardware: hw(32, [['Vulkan0', 'RTX 5070 Ti', 2]]),
    requirement: { ramBytes: 4 * GB, vramBytes: 6 * GB },
  });
  assert.equal(r.verdict, 'cpu');
  assert.equal(r.cpuViable, true);
  assert.equal(r.gpu, null);
  assert.match(r.recommendation, /CPU/i);
});

test('neither GPU nor RAM fits -> none verdict with actionable advice', () => {
  const r = assess({
    hardware: hw(2, [['Vulkan0', 'RTX 5070 Ti', 2]]),
    requirement: { ramBytes: 8 * GB, vramBytes: 6 * GB },
  });
  assert.equal(r.verdict, 'none');
  assert.equal(r.cpuViable, false);
  assert.match(r.recommendation, /cannot run/i);
});

test('unknown capacity is never assumed to fit', () => {
  const r = assess({
    hardware: {
      ramAvailableBytes: null,
      devices: [{ id: 'Vulkan0', name: 'x', freeBytes: null }],
    },
    requirement: { ramBytes: 4 * GB, vramBytes: 6 * GB },
  });
  assert.equal(r.verdict, 'none');
  assert.equal(r.cpuViable, false);
  assert.equal(r.gpu, null);
});

test('multiple qualifying GPUs -> pick the one with most free VRAM', () => {
  const r = assess({
    hardware: hw(32, [
      ['Vulkan0', 'small', 6],
      ['Vulkan1', 'big', 12],
    ]),
    requirement: { ramBytes: 4 * GB, vramBytes: 6 * GB },
  });
  assert.equal(r.verdict, 'gpu');
  assert.equal(r.gpu.id, 'Vulkan1');
  assert.equal(r.gpuOptions.length, 2);
});

test('rejects missing hardware or requirement', () => {
  assert.throws(() => assess({ requirement: { ramBytes: 1, vramBytes: 1 } }), /Hardware/);
  assert.throws(() => assess({ hardware: hw(8, []) }), /requirement/i);
});