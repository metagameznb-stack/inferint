'use strict';
// Master doc item 2 (full source lifecycle): layered readiness probes.
//
// The owned-service registry (registry.cjs) validates a healthProbe descriptor
// {type: http|process|port, target, timeoutMs}, but nothing executed it — so
// reconcile.cjs's "unhealthy" verdict was inert (observed.health was a constant
// 'unknown'). This module is the missing executor: it runs the descriptor
// against LOCAL state and returns a bounded verdict.
//
//   process -> is the tracked process for this executable alive?
//   port    -> is host:port accepting TCP connections?
//   http    -> does the URL answer with a success status?
//
// Posture (matches the registry/reconcile around it):
//  * Local only. A probe never leaves the machine and never carries a
//    credential — the target is a URL / host:port / executable path, and
//    credentialRef is never read here.
//  * Best effort. probeHealth resolves 'healthy' | 'down' | 'unknown'. An
//    inconclusive result ('unknown': timeout or probe error) is never 'down',
//    so a probe can only withhold the "unhealthy" signal — it can never block,
//    stop or kill a service.
//  * Deterministic given the injected deps. processAlive / portOpen / httpOk are
//    injected (tests stub them); nodeHttpOk / nodePortOpen are thin real
//    defaults for production wiring.
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const DEFAULT_TIMEOUT_MS = 2500;

// Hard deadline so a hung probe can never stall the caller. A timeout rejects
// (-> 'unknown'); it is never treated as a definitive failure.
function withDeadline(promise, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('probe deadline')), timeoutMs);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// Parse a port target: "host:port", ":port", "port", or a URL.
function parsePortTarget(target) {
  const t = String(target).trim();
  try {
    const u = new URL(t);
    const port = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
    return { host: u.hostname || '127.0.0.1', port };
  } catch {
    const m = t.match(/^(?:([^:]*):)?(\d{1,5})$/);
    return m
      ? { host: m[1] || '127.0.0.1', port: Number(m[2]) }
      : { host: null, port: null };
  }
}

// Real default: HTTP readiness. true on 2xx/3xx, false on any other status or a
// connection failure (the service is not answering). A timeout is inconclusive
// and rejects, so the caller's deadline maps it to 'unknown'.
function nodeHttpOk(target, timeoutMs) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(target);
    } catch {
      return reject(Error('Invalid probe URL'));
    }
    const lib = url.protocol === 'https:' ? https : http;
    let settled = false;
    const req = lib.get(url, (res) => {
      res.resume();
      if (!settled) {
        settled = true;
        resolve(res.statusCode >= 200 && res.statusCode < 400);
      }
    });
    req.on('error', (e) => {
      if (settled) return;
      settled = true;
      if (e && (e.probeTimeout || e.code === 'ETIMEDOUT' || e.code === 'ECONNABORTED'))
        reject(e);
      else resolve(false);
    });
    if (timeoutMs > 0)
      req.setTimeout(timeoutMs, () =>
        req.destroy(Object.assign(Error('probe timeout'), { probeTimeout: true })),
      );
  });
}

// Real default: TCP readiness. true when the connect succeeds, false when it is
// refused/unreachable. A hung connect rejects, so the caller maps it to
// 'unknown'.
function nodePortOpen(target, timeoutMs) {
  return new Promise((resolve, reject) => {
    const { host, port } = parsePortTarget(target);
    if (!host || !Number.isInteger(port) || port <= 0 || port > 65535)
      return reject(Error('Invalid probe target'));
    let settled = false;
    const sock = net.connect({ host, port });
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            if (!settled) {
              settled = true;
              sock.destroy();
              reject(Error('probe timeout'));
            }
          }, timeoutMs)
        : null;
    sock.once('connect', () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      sock.end();
      resolve(true);
    });
    sock.once('error', () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      sock.destroy();
      resolve(false);
    });
  });
}

// Execute one healthProbe descriptor. deps: { httpOk, portOpen, processAlive }.
// Resolves 'healthy' | 'down' | 'unknown'; never rejects.
async function probeHealth(healthProbe, deps = {}) {
  if (!healthProbe || typeof healthProbe !== 'object') return 'unknown';
  const { type, target } = healthProbe;
  const timeoutMs =
    Number.isSafeInteger(healthProbe.timeoutMs) && healthProbe.timeoutMs > 0
      ? healthProbe.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  if (typeof target !== 'string' || !target.trim()) return 'unknown';
  const fn =
    type === 'http'
      ? deps.httpOk
      : type === 'port'
        ? deps.portOpen
        : type === 'process'
          ? deps.processAlive
          : undefined;
  if (typeof fn !== 'function') return 'unknown';
  try {
    const ok = await withDeadline(fn(target, timeoutMs), timeoutMs);
    return ok ? 'healthy' : 'down';
  } catch {
    return 'unknown';
  }
}

// Run probes for a set of services and return a serviceId -> health map.
// Best-effort: a service without a descriptor is skipped, a probe never throws.
async function probeServices({ registry, serviceIds, deps = {} }) {
  const health = new Map();
  if (!registry || typeof registry.get !== 'function') return health;
  for (const serviceId of serviceIds || []) {
    let probe = null;
    try {
      const entry = registry.get(serviceId);
      probe = entry && entry.descriptor && entry.descriptor.healthProbe;
    } catch {
      probe = null;
    }
    if (!probe) continue;
    health.set(serviceId, await probeHealth(probe, deps));
  }
  return health;
}

module.exports = {
  probeHealth,
  probeServices,
  nodeHttpOk,
  nodePortOpen,
  parsePortTarget,
  DEFAULT_TIMEOUT_MS,
};