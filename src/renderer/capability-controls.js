'use strict';
(() => {
  const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
  window.InferintCapabilityControls = {render(parent, {runtime, call, refresh, openSource}) {
    if (!runtime) { parent.hidden = true; return; }
    parent.hidden = false;
    // Do not destroy a draft while unrelated telemetry/state updates arrive.
    const fingerprint = JSON.stringify(runtime);
    if (parent.dataset.fingerprint === fingerprint) return;
    const drafts = new Map([...parent.querySelectorAll('article[data-feature]')].map(node => [node.dataset.feature, {revision: node.dataset.revision, enabled: node.querySelector('input').checked, provider: node.querySelector('select').value}]));
    parent.dataset.fingerprint = fingerprint;
    parent.replaceChildren(el('h3', 'Capability availability and providers'), el('p', 'Disable capabilities for this installation or select an available provider. Environment restrictions take precedence. Unimplemented providers cannot be enabled; failures never select another provider automatically.'));
    if (!runtime.available) { const error = el('p', runtime.error); error.setAttribute('role', 'alert'); parent.append(error); return; }
    const restrictions = [];
    if (runtime.managed.localOnly) restrictions.push('Local-only capability providers (chat server settings are separate)');
    if (runtime.managed.denyCapture) restrictions.push('Live capture denied');
    if (runtime.managed.disabled.length) restrictions.push('Disabled: ' + runtime.managed.disabled.join(', '));
    parent.append(el('p', restrictions.length ? 'Environment policy: ' + restrictions.join(' · ') : 'No additional deployment restrictions configured.'));
    parent.append(el('p', 'Reviewed HTTP/MCP connectors appear as optional web providers. Choose a connector that actually supplies search or page reading; its approved tools determine its capabilities. Assigned connectors remain governed by this switch even after choosing another provider. Unassigned connectors retain their separate grants.'));
    const reload = el('button', 'Refresh capability status'); reload.onclick = async () => { await call('capability-controls-status'); await refresh(); }; parent.append(reload);
    if (runtime.queues) {
      parent.append(el('p', runtime.queues.available ? 'Request bodies and replies use protected durable storage.' : 'Protected request storage is unavailable. Capability requests cannot use a plaintext fallback.'));
      for (const item of runtime.queues.attention) {
        const article = el('article'); article.setAttribute('data-output-review', item.id);
        article.append(el('h4', 'Saved reply needs review'), el('p', item.state === 'held' ? 'Current permissions prevent delivery. The saved reply has not been sent again.' : 'Delivery was interrupted. The saved reply will not be sent again automatically.'));
        if (item.chatId && openSource) {const button = el('button', 'View originating conversation'); button.onclick = () => openSource(item.chatId); article.append(button);}
        parent.append(article);
      }
    }
    for (const row of runtime.features) {
      const reasons = {disabled_by_user: 'Disabled', disabled_by_environment: 'Disabled by deployment policy', capture_denied_by_environment: 'Live capture is denied by deployment policy', provider_not_configured: 'Choose an installed provider', provider_not_implemented: 'Provider is not implemented', provider_feature_mismatch: 'Provider does not support this capability', provider_denied_by_environment: 'Provider is denied by deployment policy', network_denied_by_environment: 'Public network access is denied by deployment policy'};
      const article = el('article'), title = el('h4', row.label), status = el('p', row.effective ? 'Enabled · ' + row.provider : reasons[row.reason] || 'Unavailable');
      article.dataset.feature = row.id;
      article.dataset.revision = row.revision;
      const enableLabel = el('label', ' Enabled '), enabled = el('input'); enabled.type = 'checkbox'; enabled.checked = row.enabled; enabled.setAttribute('aria-label', row.label + ' enabled'); enableLabel.prepend(enabled);
      enableLabel.className = 'check';
      const label = el('label', 'Provider '), provider = el('select'); provider.setAttribute('aria-label', row.label + ' provider');
      const none = el('option', 'No provider configured'); none.value = ''; provider.append(none);
      for (const p of row.providers) { const option = el('option', p.label + (p.implemented ? '' : ' — not implemented')); option.value = p.id; option.disabled = !p.implemented; provider.append(option); }
      provider.value = row.provider || ''; label.append(provider);
      const draft = drafts.get(row.id);
      if (draft?.revision === row.revision && (!draft.provider || row.providers.some(p => p.id === draft.provider))) {enabled.checked = draft.enabled; provider.value = draft.provider;}
      const environmentBlocked = runtime.managed.disabled.includes(row.id) || runtime.managed.denyCapture && row.capture;
      enabled.disabled = !row.enabled && (environmentBlocked || !row.providers.some(p => p.implemented));
      const save = el('button', 'Save capability settings'), feedback = el('p'); feedback.setAttribute('role', 'status');
      save.onclick = async () => {
        save.disabled = true;
        try { await call('capability-controls-configure', {feature: row.id, enabled: enabled.checked, provider: provider.value || null, expectedRevision: row.revision}); feedback.textContent = 'Saved.'; await refresh(); }
        catch (e) { feedback.textContent = e.message; }
        finally { save.disabled = false; }
      };
      article.append(title, status, enableLabel, label, save, feedback); parent.append(article);
    }
    if (runtime.attention.length) parent.append(el('h4', 'Operations requiring review'), el('p', 'No operation will be replayed here. For paused work, return to the original conversation after reviewing settings. Reconcile hosted MCP outcomes in their connector review as well.'));
    for (const job of runtime.attention) {
      const row = el('article'); row.append(el('p', job.feature + ' · ' + job.provider + ' · ' + job.state + ' · ' + job.reason));
      const outcome = el('select'); outcome.setAttribute('aria-label', 'Verified operation outcome');
      for (const [value, label] of [['', 'Choose verified outcome'], ['completed', 'Verified remote completion'], ['failed', 'Verified failure / no completion'], ['cancelled', 'Verified cancellation']]) { if (job.state !== 'outcome_unknown' && value === 'completed') continue; const option = el('option', label); option.value = value; outcome.append(option); }
      const note = el('textarea'); note.setAttribute('aria-label', 'Operation verification note'); note.placeholder = 'What did you check? Do not include credentials.'; note.maxLength = 4000;
      const save = el('button', 'Record verified outcome'), feedback = el('p'); feedback.setAttribute('role', 'status');
      save.onclick = async () => {save.disabled = true; try { await call('capability-operation-review', {id: job.id, expectedUpdated: job.updated, outcome: outcome.value, note: note.value}); await refresh(); } catch (e) {feedback.textContent = e.message;} finally {save.disabled = false;} };
      row.append(outcome, note, save, feedback); parent.append(row);
    }
  }};
})();
