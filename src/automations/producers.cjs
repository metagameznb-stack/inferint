'use strict';
// UA-A02 producers: host-owned adapters from REAL system events to the durable
// event registry. Each producer is a named, bounded identity that observes an
// event that actually happened — a task that really reached 'complete', a file
// that really changed, a scheduled job that really came due. Producers never
// invent events and never authorize anything; payloads are data, and the host
// (registry.onAccepted -> triggerFromEvent) decides what, if anything, fires.
//
// Wiring contract: a producer is registered once at boot
// (registerEventProducers([{id, types}, ...])) and its observe() is called by
// the real detection site. observe() returns the registry's {accepted, ...}
// verdict verbatim — a debounced/duplicate/rate-limited event degrades, never
// throws, so a noisy source can never crash the producer or the host.
const boundText = (v, name, max) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max)
    throw Error('Invalid producer ' + name);
  return v.trim();
};
const safeTime = (v) =>
  Number.isSafeInteger(v) && v >= 0 ? v : Date.now();
const safeRevision = (v) =>
  Number.isSafeInteger(v) && v >= 0 && v <= 1e9 ? v : 0;
const clip = (v, max) =>
  typeof v === 'string' ? v.slice(0, max) : v == null ? null : String(v).slice(0, max);

// A task that reached the terminal 'complete' state. The subject is the task
// id; the payload carries only a short, non-secret objective excerpt.
function taskCompletionProducer(registry, { producer = 'task-lifecycle' } = {}) {
  const id = boundText(producer, 'producer id', 200);
  return {
    id,
    types: ['task.completion'],
    observe(task, { time = null, revision = null } = {}) {
      if (!task || typeof task !== 'object' || Array.isArray(task))
        throw Error('Invalid task for task.completion');
      return registry.record({
        type: 'task.completion',
        source: id,
        subject: boundText(typeof task.id === 'string' ? task.id : '', 'task id', 400),
        revision: safeRevision(revision),
        time: safeTime(time),
        data: { objective: clip(task.objective, 200) },
      });
    },
  };
}

// A file that changed inside a watched workspace. The subject is the watched
// root; the payload carries the changed path (clipped) so a subscriber can see
// what moved without the producer interpreting it.
function fileChangeProducer(registry, { producer = 'workspace-watch' } = {}) {
  const id = boundText(producer, 'producer id', 200);
  return {
    id,
    types: ['file.changed'],
    observe({ root, path: changed, time = null } = {}, { revision = null } = {}) {
      if (typeof root !== 'string' || !root.trim())
        throw Error('Invalid watch root for file.changed');
      return registry.record({
        type: 'file.changed',
        source: id,
        subject: boundText(root, 'watch root', 400),
        revision: safeRevision(revision),
        time: safeTime(time),
        data: { path: clip(typeof changed === 'string' ? changed : null, 400) },
      });
    },
  };
}

// A scheduled automation job that came due. The subject is the job id; the
// payload carries the occurrence slot so the fire is traceable. This is the
// scheduler reporting a real due occurrence, not a synthetic trigger.
function reportDueProducer(registry, { producer = 'automation-scheduler' } = {}) {
  const id = boundText(producer, 'producer id', 200);
  return {
    id,
    types: ['report.due'],
    observe(job, { time = null, revision = null } = {}) {
      if (!job || typeof job !== 'object' || Array.isArray(job))
        throw Error('Invalid job for report.due');
      return registry.record({
        type: 'report.due',
        source: id,
        subject: boundText(typeof job.id === 'string' ? job.id : '', 'job id', 400),
        revision: safeRevision(revision),
        time: safeTime(time),
        data: { slot: clip(job.slot ?? null, 200), nextDue: safeTime(job.nextDue ?? null) },
      });
    },
  };
}

// The three approved producers, in registration order. Returned as the
// {id, types} list the registry boot expects, so a host can register exactly
// these and hold the observe() handles.
function createEventProducers(registry) {
  return {
    taskCompletion: taskCompletionProducer(registry),
    fileChange: fileChangeProducer(registry),
    reportDue: reportDueProducer(registry),
    list() {
      return [
        { id: this.taskCompletion.id, types: this.taskCompletion.types },
        { id: this.fileChange.id, types: this.fileChange.types },
        { id: this.reportDue.id, types: this.reportDue.types },
      ];
    },
  };
}

module.exports = {
  taskCompletionProducer,
  fileChangeProducer,
  reportDueProducer,
  createEventProducers,
};