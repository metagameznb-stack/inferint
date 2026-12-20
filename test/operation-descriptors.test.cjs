'use strict';
// UA-C01 stage 1: operation descriptors. Pins the descriptor schema, registry
// coverage against the real dispatched coding tools (anti-drift), and the pure
// revalidation matrix. Descriptors are guidance metadata — these tests also
// pin that revalidation never claims authority beyond policy guidance.
const test = require('node:test'), assert = require('node:assert/strict');
const {descriptor, revalidate, REGISTRY, BY_OPERATION, CODING_OPERATIONS, RISK, EFFECT} = require('../src/capabilities/operation-descriptors.cjs');
const {CODING_TOOLS} = require('../src/tasks/executor.cjs');

test('descriptor schema is validated and frozen', t => {
  const good = descriptor({operation: 'read_file', risk: 'low', scope: 'approved-workspace', effect: 'read'});
  assert.equal(good.operation, 'read_file');
  assert.equal(good.resources.network, false, 'resource flags default to false');
  assert.ok(Object.isFrozen(good) && Object.isFrozen(good.resources));
  assert.throws(() => descriptor({operation: 'x', risk: 'extreme', scope: 's', effect: 'read'}), /risk/);
  assert.throws(() => descriptor({operation: 'x', risk: 'low', scope: 's', effect: 'teleport'}), /side-effect/);
  assert.throws(() => descriptor({operation: 'Bad Name', risk: 'low', scope: 's', effect: 'read'}), /identity/);
  assert.throws(() => descriptor({operation: 'x', risk: 'low', scope: '', effect: 'read'}), /scope/);
  assert.throws(() => descriptor({operation: 'x', risk: 'low', scope: 's', effect: 'read', resources: {network: 'yes'}}), /resource/);
  assert.ok(RISK.includes('high') && EFFECT.includes('capture'));
});

test('every dispatched coding tool has a descriptor with the right effect class', t => {
  const dispatched = CODING_TOOLS.map(tool => tool.function.name);
  assert.ok(dispatched.length >= 9);
  for (const name of dispatched) {
    const desc = BY_OPERATION.get(name);
    assert.ok(desc, 'descriptor exists for ' + name);
    assert.equal(desc.operation, name);
  }
  const byName = Object.fromEntries(CODING_OPERATIONS.map(d => [d.operation, d]));
  assert.equal(byName.list_files.effect, 'read');
  assert.equal(byName.read_file.effect, 'read');
  assert.equal(byName.search_files.effect, 'read');
  assert.equal(byName.write_file.effect, 'write');
  assert.equal(byName.edit_file.effect, 'write');
  assert.equal(byName.run_command.effect, 'external');
  assert.equal(byName.run_command.risk, 'high');
  assert.equal(byName.finish_task.effect, 'external');
  assert.equal(byName.update_plan.effect, 'internal');
  assert.equal(byName.report_blocker.effect, 'internal');
});

test('revalidation denies capture under denyCapture and allows it otherwise', t => {
  const camera = BY_OPERATION.get('vision_camera');
  assert.equal(revalidate(camera, {policy: {denyCapture: true}}).allowed, false);
  assert.match(revalidate(camera, {policy: {denyCapture: true}}).reason, /Capture is denied/);
  assert.equal(revalidate(camera, {policy: {}}).allowed, true);
});

test('revalidation denies network resources under localOnly or task-level denial', t => {
  const connector = BY_OPERATION.get('cap_connector');
  assert.equal(revalidate(connector, {policy: {localOnly: true}}).allowed, false);
  assert.match(revalidate(connector, {policy: {localOnly: true}}).reason, /Local-only/);
  assert.equal(revalidate(connector, {policy: {}, context: {network: false}}).allowed, false);
  assert.match(revalidate(connector, {policy: {}, context: {network: false}}).reason, /denies network/);
  assert.equal(revalidate(connector, {policy: {}, context: {network: true}}).allowed, true);
  // Non-network operations are unaffected by network denial.
  assert.equal(revalidate(BY_OPERATION.get('read_file'), {policy: {}, context: {network: false}}).allowed, true);
});

test('revalidation honours disabled features and provider allow-lists', t => {
  const camera = BY_OPERATION.get('vision_camera');
  assert.equal(revalidate(camera, {policy: {disabled: ['vision.camera']}}).allowed, false);
  assert.match(revalidate(camera, {policy: {disabled: ['vision.camera']}}).reason, /disabled/);
  assert.equal(revalidate(camera, {policy: {disabled: ['web']}}).allowed, true, 'other features unaffected');
  const connector = BY_OPERATION.get('cap_connector');
  assert.equal(revalidate(connector, {policy: {allowedProviders: {web: ['other']}}}).allowed, false);
  assert.match(revalidate(connector, {policy: {allowedProviders: {web: ['other']}}}).reason, /Provider/);
  assert.equal(revalidate(connector, {policy: {allowedProviders: {web: ['connector']}}}).allowed, true);
  assert.equal(revalidate(connector, {policy: {}}).allowed, true, 'no allow-list means no provider restriction');
});

test('unknown operations are refused and the registry is immutable', t => {
  assert.equal(revalidate({operation: 'rm_rf'}, {policy: {}}).allowed, false);
  assert.match(revalidate({operation: 'rm_rf'}, {policy: {}}).reason, /not a described/);
  assert.throws(() => REGISTRY.push(descriptor({operation: 'x', risk: 'low', scope: 's', effect: 'read'})), TypeError);
  // The lookup table stays consistent with the frozen registry contents.
  assert.equal(BY_OPERATION.size, REGISTRY.length);
  for (const desc of REGISTRY) assert.equal(BY_OPERATION.get(desc.operation), desc);
  assert.ok(Object.isFrozen(REGISTRY));
});