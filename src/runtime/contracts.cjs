'use strict';
const ref = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
function inputEnvelope(input) {
  const fields = ['id', 'actorId', 'authEvidenceRef', 'conversationId', 'taskId', 'workspaceId', 'sourceAdapter', 'sourceEventId', 'sourceThreadId', 'replyRouteId', 'receivedAt', 'parts', 'provenanceRef', 'audienceId', 'policyRevision', 'trustClass', 'correlationId'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !fields.includes(k))) throw Error('Invalid input envelope fields');
  if (!uuid(input.id) || !ref(input.actorId) || !ref(input.authEvidenceRef) || !uuid(input.conversationId) || !ref(input.sourceAdapter) || !ref(input.sourceEventId) || !ref(input.replyRouteId) || !ref(input.provenanceRef) || !ref(input.audienceId) || !/^[a-f0-9]{64}$/.test(input.policyRevision) || !ref(input.correlationId)) throw Error('Invalid input routing or authority references');
  for (const field of ['taskId', 'workspaceId', 'sourceThreadId']) if (input[field] !== undefined && !ref(input[field])) throw Error('Invalid optional input reference');
  if (!Number.isSafeInteger(input.receivedAt) || input.receivedAt < 0 || !['local_user', 'external_untrusted'].includes(input.trustClass)) throw Error('Invalid input provenance');
  if (!Array.isArray(input.parts) || !input.parts.length || input.parts.length > 32) throw Error('Invalid typed input parts');
  for (const part of input.parts) {
    if (!part || typeof part !== 'object' || Array.isArray(part)) throw Error('Invalid input part');
    if (part.type === 'text') {
      if (Object.keys(part).some(k => !['type', 'text'].includes(k)) || typeof part.text !== 'string' || part.text.length > 32000) throw Error('Invalid text part');
    } else if (['assetRef', 'transcriptRef'].includes(part.type)) {
      if (Object.keys(part).some(k => !['type', 'id'].includes(k)) || !uuid(part.id)) throw Error('Invalid asset reference');
    } else throw Error('Unsupported input modality');
  }
  if (Buffer.byteLength(JSON.stringify(input)) > 65536) throw Error('Input envelope exceeds limits');
  return JSON.parse(JSON.stringify(input));
}
module.exports = {inputEnvelope};
