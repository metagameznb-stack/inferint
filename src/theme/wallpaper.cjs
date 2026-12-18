'use strict';
// Wallpaper discovery for chameleon theming. Best-effort and side-effect
// free: returns a filesystem path to the current desktop wallpaper, or null.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function exec(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (error, stdout) => {
      resolve(error ? null : String(stdout || '').trim());
    });
  });
}

function fileUriToPath(uri) {
  if (!uri) return null;
  const cleaned = uri.replace(/^['"]|['"]$/g, '').trim();
  if (!cleaned.startsWith('file://')) return null;
  try {
    const decoded = decodeURIComponent(cleaned.slice('file://'.length));
    return decoded.startsWith('/') ? decoded : '/' + decoded;
  } catch {
    return null;
  }
}

// Linux: GNOME via gsettings (picture-uri, then picture-uri-dark), then
// XDG user-dirs fallback scan of common wallpaper folders.
async function linuxWallpaper() {
  for (const key of ['picture-uri', 'picture-uri-dark']) {
    const out = await exec('gsettings', ['get', 'org.gnome.desktop.background', key]);
    const p = fileUriToPath(out);
    if (p && fs.existsSync(p)) return p;
  }
  const candidates = [];
  const dirs = [
    path.join(os.homedir(), 'Pictures', 'wallpapers'),
    path.join(os.homedir(), 'Pictures'),
    '/usr/share/backgrounds',
    '/usr/share/gnome-background-properties',
  ];
  for (const dir of dirs) {
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (/\.(png|jpe?g|webp|bmp|avif)$/i.test(name)) candidates.push(path.join(dir, name));
    }
  }
  // Prefer the most recently modified candidate as a heuristic.
  let best = null;
  let bestMtime = 0;
  for (const candidate of candidates) {
    try {
      const { mtimeMs } = fs.statSync(candidate);
      if (mtimeMs > bestMtime) {
        bestMtime = mtimeMs;
        best = candidate;
      }
    } catch { /* ignore */ }
  }
  return best;
}

// Windows: registry HKCU\Control Panel\Desktop WallPaper, then the theme's
// TranscodedWallpaper cache.
async function windowsWallpaper() {
  const out = await exec('reg', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper']);
  if (out) {
    const match = out.match(/WallPaper\s+REG_SZ\s+(.+)/i);
    if (match) {
      const p = match[1].trim();
      if (p && fs.existsSync(p)) return p;
    }
  }
  const transcoded = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
  if (fs.existsSync(transcoded)) return transcoded;
  return null;
}

async function wallpaperPath(platform = process.platform) {
  try {
    if (platform === 'win32') return await windowsWallpaper();
    if (platform === 'linux' || platform === 'freebsd') return await linuxWallpaper();
    return null;
  } catch {
    return null;
  }
}

module.exports = { wallpaperPath, fileUriToPath };