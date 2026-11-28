'use strict';
// Conservative gates for opt-in, single-runner experiments. Not a feasibility certificate.
const GIB = 1024 ** 3;
const DEFAULTS = Object.freeze({ramReserveBytes: 24 * GIB, gpuReserveBytes: 3 * GIB, diskReserveBytes: 8 * GIB, maxAgeMs: 5000, maxTemperatureC: 82});
function preflight(snapshot, allocation = {}, now = Date.now(), policy = DEFAULTS) {
  const errors = [];
  if (!snapshot || !Number.isFinite(snapshot.at) || now < snapshot.at || now - snapshot.at > policy.maxAgeMs) return {ok: false, errors: ['stale_resources']};
  const growth = key => Object.hasOwn(allocation,key) ? allocation[key] : 0;
  for (const [key, reserve, growthBytes] of [['ramFreeBytes', policy.ramReserveBytes, growth('ramBytes')], ['gpuFreeBytes', policy.gpuReserveBytes, growth('gpuBytes')], ['diskFreeBytes', policy.diskReserveBytes, growth('diskBytes')]]) {
    if (!Number.isFinite(snapshot[key]) || snapshot[key] < 0 || !Number.isFinite(growthBytes) || growthBytes < 0) errors.push('unknown_' + key);
    else if (snapshot[key] - growthBytes < reserve) errors.push('headroom_' + key);
  }
  if (!Number.isFinite(snapshot.temperatureC) || snapshot.temperatureC < 0 || snapshot.temperatureC > policy.maxTemperatureC) errors.push('gpu_temperature');
  return {ok: errors.length === 0, errors};
}
const median = values => {const s = [...values].sort((a,b) => a-b); return s.length % 2 ? s[(s.length-1)/2] : (s[s.length/2-1]+s[s.length/2])/2;};
function summarize(samples) {
  const keys = ['decodeTps','ttftMs','prefillTps','wallMs'];
  if (!samples.length || samples.some(s => !s.valid || keys.some(k => !Number.isFinite(s[k]) || s[k] <= 0))) return null;
  return Object.fromEntries(keys.map(k => [k, median(samples.map(s => s[k]))]));
}
function compare(before, candidate, after, {minimum = 6, gainFloor = .05, regression = .03} = {}) {
  if ([before,candidate,after].some(s => s.length < minimum)) return {status:'inconclusive', reason:'insufficient_repetitions'};
  const a = summarize(before), b = summarize(candidate), c = summarize(after);
  if (!a || !b || !c) return {status:'rejected',reason:'invalid_samples'};
  // Both controls must agree; drift is not attributed to the candidate.
  const drift = Math.abs(c.decodeTps/a.decodeTps-1);
  if (drift > .10) return {status:'inconclusive',reason:'control_drift',before:a,candidate:b,after:c};
  const dispersion = Math.max(...[before,after].map(s => {const m=median(s.map(x=>x.decodeTps));return median(s.map(x=>Math.abs(x.decodeTps-m)))/m;}));
  const gain = Math.min(b.decodeTps/a.decodeTps-1,b.decodeTps/c.decodeTps-1);
  const ttftRegression = Math.max(b.ttftMs/a.ttftMs-1,b.ttftMs/c.ttftMs-1);
  const prefillRegression = Math.max(1-b.prefillTps/a.prefillTps,1-b.prefillTps/c.prefillTps);
  const status = ttftRegression > regression || prefillRegression > regression ? 'rejected' : gain > Math.max(gainFloor,dispersion) ? 'candidate' : 'no_proven_gain';
  return {status,gain,ttftRegression,prefillRegression,dispersion,before:a,candidate:b,after:c,qualification:false};
}
module.exports = {DEFAULTS,preflight,median,summarize,compare};
