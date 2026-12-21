'use strict';
// UA-I01 stage 1: general generation request/result contract. Typed,
// bounded, validated — providers receive a frozen request and return a
// validated result. Only VERIFIED operations are advertised: edit/upscale
// are refused until a stage proves them (spec I01).
const OPERATIONS = Object.freeze(['generate']);
const VERIFIED_OPERATIONS = Object.freeze(['generate']);
const FORMATS = Object.freeze(['png', 'jpeg', 'webp']);
const UUID = /^[a-f0-9-]{36}$/;
const SHA256 = /^[a-f0-9]{64}$/;

const text = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0'))
    throw Error('Invalid ' + label);
  return value.trim();
};

function validateRequest(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request))
    throw Error('Invalid generation request');
  const allowed = new Set([
    'operation', 'prompt', 'sourceArtifactIds', 'width', 'height',
    'seed', 'options', 'resourceEstimate',
  ]);
  for (const key of Object.keys(request))
    if (!allowed.has(key))
      throw Error('Unknown generation request field: ' + key);
  if (!OPERATIONS.includes(request.operation))
    throw Error('Unsupported generation operation: ' + String(request.operation));
  if (!VERIFIED_OPERATIONS.includes(request.operation))
    throw Error('Generation operation not verified: ' + String(request.operation));
  const prompt = text(request.prompt, 4000, 'generation prompt');
  const sources = request.sourceArtifactIds === undefined ? [] : request.sourceArtifactIds;
  if (
    !Array.isArray(sources) ||
    sources.length > 8 ||
    sources.some((a) => typeof a !== 'string' || !UUID.test(a))
  )
    throw Error('Invalid source artifact IDs');
  if (request.operation === 'generate' && sources.length)
    throw Error('A generate request takes no source artifacts; use the edit operation');
  const dimension = (value, label) => {
    if (!Number.isSafeInteger(value) || value < 64 || value > 4096)
      throw Error('Invalid ' + label);
    return value;
  };
  const width = dimension(request.width, 'width');
  const height = dimension(request.height, 'height');
  let seed = null;
  if (request.seed !== undefined && request.seed !== null) {
    if (!Number.isSafeInteger(request.seed) || request.seed < 0)
      throw Error('Invalid seed');
    seed = request.seed;
  }
  let options = {};
  if (request.options !== undefined) {
    if (
      !request.options ||
      typeof request.options !== 'object' ||
      Array.isArray(request.options) ||
      Buffer.byteLength(JSON.stringify(request.options)) > 8192
    )
      throw Error('Invalid generation options');
    options = request.options;
  }
  let resourceEstimate = null;
  if (request.resourceEstimate !== undefined && request.resourceEstimate !== null) {
    const estimate = request.resourceEstimate;
    if (
      !estimate ||
      typeof estimate !== 'object' ||
      !Number.isSafeInteger(estimate.bytes) ||
      estimate.bytes < 0
    )
      throw Error('Invalid resource estimate');
    resourceEstimate = {bytes: estimate.bytes};
  }
  return Object.freeze({
    operation: request.operation,
    prompt,
    sourceArtifactIds: Object.freeze([...sources]),
    width,
    height,
    seed,
    options: Object.freeze({...options}),
    resourceEstimate: resourceEstimate ? Object.freeze(resourceEstimate) : null,
  });
}

function validateResult(result, request) {
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw Error('Invalid generation result');
  const allowed = new Set([
    'artifactId', 'sha256', 'format', 'width', 'height', 'provider',
    'elapsedMs', 'bytes',
  ]);
  for (const key of Object.keys(result))
    if (!allowed.has(key))
      throw Error('Unknown generation result field: ' + key);
  if (typeof result.artifactId !== 'string' || !UUID.test(result.artifactId))
    throw Error('Invalid result artifact ID');
  if (typeof result.sha256 !== 'string' || !SHA256.test(result.sha256))
    throw Error('Invalid result digest');
  if (!FORMATS.includes(result.format))
    throw Error('Unsupported result format: ' + String(result.format));
  if (!Number.isSafeInteger(result.width) || !Number.isSafeInteger(result.height) || result.width < 1 || result.height < 1)
    throw Error('Invalid result dimensions');
  if (request && (result.width !== request.width || result.height !== request.height))
    throw Error('Result dimensions differ from the request');
  if (typeof result.provider !== 'string' || !result.provider.trim())
    throw Error('Invalid result provider');
  if (!Number.isSafeInteger(result.elapsedMs) || result.elapsedMs < 0)
    throw Error('Invalid result elapsed time');
  if (!Number.isSafeInteger(result.bytes) || result.bytes < 0)
    throw Error('Invalid result size');
  return Object.freeze({
    artifactId: result.artifactId,
    sha256: result.sha256,
    format: result.format,
    width: result.width,
    height: result.height,
    provider: result.provider,
    elapsedMs: result.elapsedMs,
    bytes: result.bytes,
  });
}

module.exports = {
  validateRequest,
  validateResult,
  OPERATIONS,
  VERIFIED_OPERATIONS,
  FORMATS,
};