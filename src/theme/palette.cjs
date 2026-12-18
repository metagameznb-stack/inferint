'use strict';
// Chameleon theme support: wallpaper hue extraction + token override mapping.
// Pure functions only; the Electron side (nativeImage sampling, wallpaper
// discovery) lives in main.cjs and feeds dominantHue() a raw BGRA buffer.

function hexToRgb(hex) {
  let s = String(hex).replace('#', '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  let alpha = '';
  if (s.length === 4) {
    alpha = s.slice(3);
    s = s.slice(0, 3).split('').map((c) => c + c).join('');
  }
  if (s.length === 8) {
    alpha = s.slice(6);
    s = s.slice(0, 6);
  }
  return {
    rgb: [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)],
    alpha,
  };
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.min(1, Math.max(0, s));
  l = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb;
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return rgb.map((v) => Math.round((v + m) * 255));
}

function hexToHsl(hex) {
  const { rgb } = hexToRgb(hex);
  return rgbToHsl(...rgb);
}

function hslToHex(h, s, l) {
  return '#' + hslToRgb(h, s, l).map((v) => v.toString(16).padStart(2, '0')).join('');
}

// dominantHue: histogram of vivid mid-tone pixels in a BGRA buffer.
// Returns {hue, saturation, lightness, coverage} or null when the wallpaper
// has no usable color (gray/black/white photos, unreadable image).
function dominantHue(pixels, width, height) {
  const BINS = 24;
  const hist = new Array(BINS).fill(0);
  const sumCos = new Array(BINS).fill(0);
  const sumSin = new Array(BINS).fill(0);
  const sumS = new Array(BINS).fill(0);
  const sumL = new Array(BINS).fill(0);
  let vivid = 0;
  const rows = Math.min(height, pixels.length / (4 * width));
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const b = pixels[i], g = pixels[i + 1], r = pixels[i + 2], a = pixels[i + 3];
      if (a < 128) continue;
      const [h, s, l] = rgbToHsl(r, g, b);
      if (s < 0.2 || l < 0.1 || l > 0.9) continue;
      vivid++;
      const weight = s * (1 - Math.abs(l - 0.5));
      const bin = Math.min(BINS - 1, Math.floor(h / (360 / BINS)));
      hist[bin] += weight;
      const rad = (h * Math.PI) / 180;
      sumCos[bin] += Math.cos(rad) * weight;
      sumSin[bin] += Math.sin(rad) * weight;
      sumS[bin] += s * weight;
      sumL[bin] += l * weight;
    }
  }
  if (!vivid) return null;
  let best = 0;
  for (let i = 1; i < BINS; i++) if (hist[i] > hist[best]) best = i;
  if (hist[best] <= 0) return null;
  const meanHue = (Math.atan2(sumSin[best], sumCos[best]) * 180) / Math.PI;
  return {
    hue: (meanHue + 360) % 360,
    saturation: sumS[best] / hist[best],
    lightness: sumL[best] / hist[best],
    coverage: vivid / (width * rows || 1),
  };
}

// chameleonOverrides: map a wallpaper hue onto generated theme tokens.
// Accent-family tokens take the wallpaper hue (structure preserved); neutral
// surfaces get a subtle tint; semantic colors (warn/error/info) and text stay.
// `base` is 'dark' or 'light'; `manifest` entries come from theme/manifest.cjs.
function chameleonOverrides(manifest, base, hue) {
  if (hue == null || !Number.isFinite(hue)) return {};
  const out = {};
  for (const entry of manifest) {
    if (entry.fam !== 'accent') continue;
    const active = base === 'light' ? entry.light : entry.hex;
    const [, s, l] = hexToHsl(active);
    const tinted = hslToHex(hue, Math.max(s, 0.4), l) + (entry.alpha || '');
    if (tinted.toLowerCase() === String(active).toLowerCase()) continue;
    out['--t' + entry.t] = tinted;
  }
  // Subtle surface tint: neutral tokens that are surfaces in the dark design
  // (l < 0.5) get a low-saturation wash of the wallpaper hue. Text tokens
  // (l >= 0.5 in the dark design), shadows and scrims (l < 0.07) are never
  // touched.
  for (const entry of manifest) {
    if (entry.fam !== 'neutral' || entry.l >= 0.5 || entry.l < 0.07) continue;
    const active = base === 'light' ? entry.light : entry.hex;
    const [, , l] = hexToHsl(active);
    const tinted = hslToHex(hue, 0.12, l) + (entry.alpha || '');
    if (tinted.toLowerCase() === String(active).toLowerCase()) continue;
    out['--t' + entry.t] = tinted;
  }
  return out;
}

module.exports = { hexToRgb, rgbToHsl, hslToRgb, hexToHsl, hslToHex, dominantHue, chameleonOverrides };