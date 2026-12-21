'use strict';
// UA-B01 stage 1: isolated browser actions bound to canonical task steps.
// Observations carry session/tab identity, URL, the navigation revision
// (epoch) and a fingerprint; actions reference the observation they were
// reviewed against — a stale reference is REFUSED (re-observe), never
// executed. Consequential/auth handoffs pause the task with a TYPED WAIT
// (gui_session) and never carry credentials. Bindings are durable journal
// events (T03 effect authority — no second store); session metadata is
// recoverable and secret-free; after a restart the page state must be
// revalidated before any action.
const ACTION_TYPES = Object.freeze([
  'navigate', 'click', 'type', 'scroll', 'submit', 'upload', 'download', 'auth_handoff',
]);
const SECRET_KEY = /(password|passwd|secret|credential|cookie|token|api[-_]?key|authorization|session[-_]?key|private[-_]?key)/i;
const SHA256 = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9-]{36}$/;

const bounded = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0'))
    throw Error('Invalid ' + label);
  return value.trim();
};

function validateObservation(observation) {
  if (!observation || typeof observation !== 'object' || Array.isArray(observation))
    throw Error('Invalid browser observation');
  const sessionId = observation.sessionId;
  const tabId = observation.tabId;
  if (typeof sessionId !== 'string' || !UUID.test(sessionId))
    throw Error('Invalid browser session identity');
  if (typeof tabId !== 'string' || !UUID.test(tabId))
    throw Error('Invalid browser tab identity');
  const url = bounded(observation.url, 2000, 'observation url');
  if (!Number.isSafeInteger(observation.epoch) || observation.epoch < 0)
    throw Error('Invalid navigation revision');
  if (typeof observation.fingerprint !== 'string' || !SHA256.test(observation.fingerprint))
    throw Error('Invalid observation fingerprint');
  let elements = [];
  if (observation.elements !== undefined) {
    if (!Array.isArray(observation.elements) || observation.elements.length > 200)
      throw Error('Invalid observation elements');
    elements = observation.elements.map((element) => {
      if (!element || typeof element !== 'object')
        throw Error('Invalid observed element');
      return {
        id: bounded(element.id, 128, 'element id'),
        role: bounded(element.role, 64, 'element role'),
        name: typeof element.name === 'string' && element.name.length <= 256 ? element.name : '',
      };
    });
  }
  return Object.freeze({sessionId, tabId, url, epoch: observation.epoch, fingerprint: observation.fingerprint, elements: Object.freeze(elements)});
}

function validateAction(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action))
    throw Error('Invalid browser action');
  for (const key of Object.keys(action))
    if (SECRET_KEY.test(key))
      throw Error('Credentials never travel through browser actions');
  if (!ACTION_TYPES.includes(action.type))
    throw Error('Unsupported browser action: ' + String(action.type));
  const result = {type: action.type};
  if (action.type === 'auth_handoff') {
    if (action.note !== undefined && !(typeof action.note === 'string' && action.note.length <= 500))
      throw Error('Invalid handoff note');
    result.note = action.note || '';
    return Object.freeze(result);
  }
  if (action.target !== undefined) result.target = bounded(action.target, 128, 'action target');
  if (action.url !== undefined) result.url = bounded(action.url, 2000, 'action url');
  if (action.text !== undefined) result.text = bounded(action.text, 4000, 'action text');
  if (action.direction !== undefined) {
    if (action.direction !== 'up' && action.direction !== 'down')
      throw Error('Invalid scroll direction');
    result.direction = action.direction;
  }
  return Object.freeze(result);
}

class TaskBrowserBindings {
  constructor({repo, journal}) {
    Object.assign(this, {repo, journal});
  }
  lastBinding(taskId) {
    const events = this.journal.events({kind: 'cowork.browser_action', limit: 200, latest: true});
    for (const event of events)
      if (event.detail && event.detail.taskId === taskId) return event.detail;
    return null;
  }
  lastSession(taskId) {
    const events = this.journal.events({kind: 'cowork.session_metadata', limit: 200, latest: true});
    for (const event of events)
      if (event.detail && event.detail.taskId === taskId) return event.detail;
    return null;
  }
  bind({taskId, observation, action}) {
    const row = this.repo.readTask(taskId); // unknown task throws
    if (!['active', 'recovering'].includes(row.row.status))
      throw Error('Browser actions bind to a running task step');
    const obs = validateObservation(observation);
    const act = validateAction(action);
    // Stale rule: the action must reference the CURRENT observation. A
    // drifted navigation revision or fingerprint means the reviewed page is
    // gone — refuse and re-observe, never act on a stale element.
    const last = this.lastBinding(taskId);
    if (last && (last.epoch !== obs.epoch || last.fingerprint !== obs.fingerprint))
      throw Error('Stale observation; re-observe before acting');
    const binding = {
      taskId,
      sessionId: obs.sessionId,
      tabId: obs.tabId,
      epoch: obs.epoch,
      fingerprint: obs.fingerprint,
      // Journal clean() is a whitelist: structural identifiers survive,
      // content is omitted. Bindings carry identity + revision + action
      // kind only — never page content or credentials.
      action: act.type,
      targetId: act.target || null,
    };
    this.journal.append('cowork.browser_action', binding);
    // Recoverable session metadata — never secrets. After a restart this is
    // what revalidate() checks before any action runs.
    this.journal.append('cowork.session_metadata', {
      taskId, sessionId: obs.sessionId, tabId: obs.tabId,
      epoch: obs.epoch, fingerprint: obs.fingerprint,
    });
    let wait = null;
    if (act.type === 'auth_handoff') {
      // Human auth handoff PAUSES the task with a typed wait. Credentials
      // never pass through this layer — the handoff note is bounded text.
      this.repo.commitTransition(row.row, {status: 'blocked', waitReason: 'gui_session'});
      wait = {waitReason: 'gui_session'};
    }
    return {binding, wait};
  }
  revalidate({taskId, observation}) {
    const meta = this.lastSession(taskId);
    if (!meta) return {revalidated: false, reason: 'No recorded session for this task; observe first'};
    const obs = validateObservation(observation);
    if (obs.sessionId !== meta.sessionId || obs.tabId !== meta.tabId)
      return {revalidated: false, reason: 'Session or tab changed; revalidate the page state before acting'};
    if (obs.epoch !== meta.epoch || obs.fingerprint !== meta.fingerprint)
      return {revalidated: false, reason: 'Page state changed since the last action; reobserve before acting'};
    return {revalidated: true};
  }
}

module.exports = {TaskBrowserBindings, validateObservation, validateAction, ACTION_TYPES};