'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  hexToHsl,
  hslToHex,
  dominantHue,
  chameleonOverrides,
} = require('../src/theme/palette.cjs');
const manifest = require('../src/theme/manifest.cjs');
const { fileUriToPath } = require('../src/theme/wallpaper.cjs');

const RENDERER = path.join(__dirname, '..', 'src', 'renderer');

test('hex/HSL round-trips stay within one LSB', () => {
  for (const hex of ['#9ee2c1', '#101721', '#ffd59e', '#e0564f', '#b8caff', '#000000', '#ffffff']) {
    const [h, s, l] = hexToHsl(hex);
    const back = hslToHex(h, s, l);
    const a = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16));
    const b = back.replace('#', '').match(/../g).map((x) => parseInt(x, 16));
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) <= 1, `${hex} -> ${back}`);
  }
});

test('dominantHue finds the dominant vivid hue of a synthetic wallpaper', () => {
  const w = 8, h = 8;
  const pixels = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    // Mostly green (hue ~120), with a gray border region.
    const gray = i % 4 === 0;
    const [r, g, b] = gray ? [128, 128, 128] : [40, 180, 60];
    pixels[i * 4] = b; pixels[i * 4 + 1] = g; pixels[i * 4 + 2] = r; pixels[i * 4 + 3] = 255;
  }
  const dom = dominantHue(pixels, w, h);
  assert.ok(dom, 'expected a dominant hue');
  assert.ok(dom.hue > 80 && dom.hue < 160, `hue ${dom.hue} not green-ish`);
  assert.ok(dom.coverage > 0.5);
});

test('dominantHue returns null for grayscale and empty input', () => {
  const w = 4, h = 4;
  const gray = Buffer.alloc(w * h * 4, 128);
  assert.equal(dominantHue(gray, w, h), null);
  assert.equal(dominantHue(Buffer.alloc(0), 0, 0), null);
});

test('chameleonOverrides tint accents and surfaces but never text or semantics', () => {
  const out = chameleonOverrides(manifest, 'dark', 210);
  const byToken = new Map(manifest.map((e) => ['--t' + e.t, e]));
  assert.ok(Object.keys(out).length > 0, 'expected overrides');
  for (const [name, value] of Object.entries(out)) {
    assert.match(value, /^#[0-9a-f]{6}([0-9a-f]{2})?$/i, `${name}=${value}`);
    const entry = byToken.get(name);
    assert.ok(entry, `unknown token ${name}`);
    assert.ok(entry.fam === 'accent' || (entry.fam === 'neutral' && entry.l < 0.5),
      `${name} (${entry.fam}, l=${entry.l}) must not be overridden`);
    if (entry.fam === 'accent') {
      const [h] = hexToHsl(value);
      assert.ok(Math.abs(h - 210) < 2 || Math.abs(h - 210) > 358, `accent hue ${h} != 210`);
    }
  }
  // Text tokens (neutral, l >= 0.5) are untouched.
  for (const entry of manifest) {
    if (entry.fam === 'neutral' && entry.l >= 0.5) {
      assert.equal(out['--t' + entry.t], undefined, `text token --t${entry.t} overridden`);
    }
    if (entry.fam === 'warn' || entry.fam === 'error') {
      assert.equal(out['--t' + entry.t], undefined, `semantic token --t${entry.t} overridden`);
    }
  }
});

test('chameleonOverrides degrades to empty without a hue', () => {
  assert.deepEqual(chameleonOverrides(manifest, 'dark', null), {});
  assert.deepEqual(chameleonOverrides(manifest, 'light', undefined), {});
});

test('light base overrides use the light-theme values', () => {
  const dark = chameleonOverrides(manifest, 'dark', 30);
  const light = chameleonOverrides(manifest, 'light', 30);
  assert.ok(Object.keys(dark).length > 0 && Object.keys(light).length > 0);
  // At least one accent differs between bases (dark accents are light, light accents are deep).
  let differs = false;
  for (const entry of manifest) {
    if (entry.fam !== 'accent') continue;
    if (dark['--t' + entry.t] && light['--t' + entry.t] &&
        dark['--t' + entry.t] !== light['--t' + entry.t]) differs = true;
  }
  assert.ok(differs, 'dark and light chameleon outputs should differ');
});

test('theme.css defines every manifest token in both themes', () => {
  const css = fs.readFileSync(path.join(RENDERER, 'theme.css'), 'utf8');
  const root = css.match(/:root\{([^}]*)\}/);
  const light = css.match(/html\[data-theme="light"\]\{([^}]*)\}/);
  assert.ok(root, 'missing :root block');
  assert.ok(light, 'missing light block');
  for (const entry of manifest) {
    assert.ok(root[1].includes(`--t${entry.t}:`), `dark missing --t${entry.t}`);
    if (entry.light.toLowerCase() !== entry.hex.toLowerCase()) {
      assert.ok(light[1].includes(`--t${entry.t}:`), `light missing --t${entry.t}`);
    }
  }
  // Legacy aliases still resolve.
  for (const name of ['--bg', '--panel', '--edge', '--text', '--muted', '--accent', '--accent-dark']) {
    assert.ok(root[1].includes(`${name}:`), `legacy alias ${name} missing`);
  }
});

test('no stray hex literals remain in tokenized stylesheets', () => {
  const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![a-zA-Z0-9])/g;
  for (const file of ['app.css', 'ui-help.css', 'project-plan.css', 'sprite-display.css']) {
    const css = fs.readFileSync(path.join(RENDERER, file), 'utf8');
    const left = [...css.matchAll(HEX)].map((m) => m[0]);
    assert.deepEqual(left, [], `${file} still has hex literals: ${left.join(' ')}`);
  }
});

test('renderer theme controller and manifest are wired into index.html', () => {
  const html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  assert.ok(html.includes('theme.css'), 'theme.css not linked');
  assert.ok(html.includes('src="theme.js"'), 'theme.js not loaded');
  assert.ok(html.includes('id="theme-mode"'), 'theme selector missing');
  for (const mode of ['system', 'light', 'dark', 'chameleon']) {
    assert.ok(html.includes(`value="${mode}"`), `theme option ${mode} missing`);
  }
});

test('fileUriToPath handles gsettings picture-uri shapes', () => {
  assert.equal(fileUriToPath("'file:///home/u/Pictures/wall.jpg'"), '/home/u/Pictures/wall.jpg');
  assert.equal(fileUriToPath('file:///wall%20paper.jpg'), '/wall paper.jpg');
  assert.equal(fileUriToPath('null'), null);
  assert.equal(fileUriToPath(''), null);
  assert.equal(fileUriToPath('http://example.com/a.jpg'), null);
});