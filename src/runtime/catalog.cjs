'use strict';

// IDs are persisted contracts. A catalog entry is not a claim of implementation.
const FEATURES = Object.freeze([
  ['web', 'Web search and page access', true, false],
  ['memory', 'Topic memory and embeddings', false, false],
  ['vision.image', 'Image understanding', false, false],
  ['vision.browser', 'Isolated web co-browsing', true, true],
  ['vision.screen', 'Selected-window and browser observations', false, true],
  ['vision.control', 'Reviewed co-work actions', false, false],
  ['vision.video', 'Video understanding', false, false],
  ['vision.camera', 'Webcam capture', false, true],
  ['speech.stt', 'Speech to text', false, false],
  ['speech.microphone', 'Microphone capture', false, true],
  ['speech.tts', 'Text to speech', false, false],
  ['channels.telegram', 'Telegram', true, false],
  ['channels.discord', 'Discord', true, false],
  ['channels.slack', 'Slack', true, false],
  ['channels.email', 'Email', true, false],
  ['channels.teams', 'Microsoft Teams', true, false],
  ['channels.whatsapp', 'WhatsApp', true, false],
  ['remote', 'Private remote interface', true, false]
].map(([id, label, network, capture]) => Object.freeze({id, label, network, capture})));
const IDS = new Set(FEATURES.map(f => f.id));
const PROVIDERS = Object.freeze([
  {id: 'vision.local', label: 'Local still-image OCR and CPU vision profiles', feature: 'vision.image', network: 'none', implemented: true},
  {id:'vision.browser.local',label:'Isolated public web co-browser',feature:'vision.browser',network:'public',implemented:true},
  {id:'vision.screen.local',label:'Session-scoped selected window and co-browser',feature:'vision.screen',network:'none',implemented:true},
  {id:'vision.control.local',label:'Reviewed selected-target controls',feature:'vision.control',network:'none',implemented:true},
  {id:'vision.camera.local',label:'Session-scoped selected webcam',feature:'vision.camera',network:'none',implemented:true},
  {id:'vision.video.local',label:'Local sampled video and audio excerpts',feature:'vision.video',network:'none',implemented:true},
  {id: 'speech.local.stt', label: 'Local speech recognition profiles', feature: 'speech.stt', network: 'none', implemented: true},
  {id: 'speech.local.tts', label: 'Local speech synthesis profiles', feature: 'speech.tts', network: 'none', implemented: true},
  {id: 'speech.local.microphone', label: 'Session-scoped desktop microphone', feature: 'speech.microphone', network: 'none', implemented: true},
  {id: 'legacy.strata', label: 'Existing Strata connector', feature: 'web', network: 'public', implemented: true},
  {id: 'web.public', label: 'Inferint web research + browser assistance', feature: 'web', network: 'public', implemented: true},
  {id: 'memory.local', label: 'Local Memory Spaces · keyword / opt-in hybrid retrieval', feature: 'memory', network: 'none', implemented: true}
].map(Object.freeze));
function featureId(id) {
  if (!IDS.has(id)) throw Error('Unknown capability family');
  return id;
}
function managedPolicy(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !['schema', 'disabled', 'localOnly', 'denyCapture', 'allowedProviders'].includes(k)) ||
      value.schema !== 'inferint.environment-policy/1') throw Error('Invalid environment policy');
  const disabled = value.disabled ?? [];
  if (!Array.isArray(disabled) || disabled.length > FEATURES.length || new Set(disabled).size !== disabled.length) throw Error('Invalid disabled capability list');
  disabled.forEach(featureId);
  for (const k of ['localOnly', 'denyCapture']) if (value[k] !== undefined && typeof value[k] !== 'boolean') throw Error('Invalid environment restriction');
  const allowed = value.allowedProviders ?? {};
  if (!allowed || typeof allowed !== 'object' || Array.isArray(allowed)) throw Error('Invalid provider restrictions');
  for (const [id, providers] of Object.entries(allowed)) {
    featureId(id);
    if (!Array.isArray(providers) || providers.length > 32 || providers.some(p => typeof p !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,79}$/.test(p))) throw Error('Invalid allowed provider list');
  }
  return {schema: value.schema, disabled: [...disabled], localOnly: value.localOnly ?? false, denyCapture: value.denyCapture ?? false, allowedProviders: structuredClone(allowed)};
}
module.exports = {FEATURES, PROVIDERS, featureId, managedPolicy};
