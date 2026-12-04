'use strict';
(() => {
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (label, fn) => {
    const b = el('button', label);
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        const p = el('p', e.message);
        p.setAttribute('role', 'alert');
        b.after(p);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  };
  async function review(chatId, { call, refresh, openCapabilities }) {
    const d = el('dialog');
    d.className = 'session-dialog recovery-dialog';
    d.setAttribute('aria-label', 'Recovery report');
    d.append(el('h2', 'Recovery report'));
    document.body.append(d);
    d.showModal();
    const close = button('Close', () => {
      d.close();
      d.remove();
    });
    d.addEventListener('cancel', () => d.remove());
    d.append(close);
    let report;
    try {
      report = await call('recovery-status', { chatId });
    } catch (error) {
      const failure = el('p', error.message);
      failure.setAttribute('role', 'alert');
      d.append(failure);
      return;
    }
    if (!report) {
      d.append(el('p', 'Conversation no longer exists'));
      return;
    }
    d.append(
      el('h3', 'Restored'),
      el(
        'p',
        report.restored.messages +
          ' saved messages · ' +
          report.restored.toolResults +
          ' saved tool results · ' +
          report.restored.attachmentReferences +
          ' attachment references' +
          (report.restored.summary ? ' · saved summary' : ''),
      ),
      el(
        'p',
        'Source: ' +
          report.source.replaceAll('_', ' ') +
          '. File references are preserved; external files are checked when used.',
      ),
      el('h3', 'Conversation and saved server memory'),
      el('p', report.context.text),
      el('h3', 'Interrupted'),
      el(
        'p',
        report.interrupted.replies +
          ' saved interrupted replies' +
          (report.interrupted.task ? ' · task interrupted or recovering' : ''),
      ),
      el('p', report.workspace),
    );
    if (report.reportWarning) d.append(el('p', report.reportWarning));
    d.append(
      el(
        'h3',
        report.blockers.length
          ? 'Reconcile before continuing'
          : 'Ready for an explicit next request',
      ),
    );
    for (const item of report.blockers) {
      const section = el('section');
      section.className = 'card';
      section.append(el('strong', item.label), el('p', item.reason));
      const finish = async () => {
        d.close();
        d.remove();
        await refresh();
      };
      if (item.kind === 'checkpoint')
        section.append(
          button('Review runtime checkpoint', async () => {
            await call('execution-recover', { chatId });
            await finish();
          }),
        );
      else if (item.kind === 'connector' || item.kind === 'capability')
        section.append(
          button('Review capability outcome', () => {
            d.close();
            d.remove();
            openCapabilities();
          }),
        );
      else if (item.kind === 'delivery') {
        section.append(
          el(
            'p',
            'Compare the originating conversation and the external service before discarding a reply. Discarding does not undo or repeat the operation.',
          ),
        );
        const note = el('textarea');
        note.rows = 3;
        note.maxLength = 4000;
        note.setAttribute('aria-label', 'Saved reply verification note');
        note.placeholder =
          'Describe the delivery and external effects you checked';
        section.append(
          note,
          button('Discard reviewed saved reply', async () => {
            if (note.value.trim().length < 20)
              throw Error(
                'Provide a specific verification note (at least 20 characters)',
              );
            await call('recovery-discard-reply', {
              chatId,
              id: item.id,
              expectedUpdated: item.updated,
              note: note.value,
            });
            await finish();
          }),
        );
      } else if (
        item.kind === 'task' ||
        (item.kind === 'journal' && item.pendingId)
      ) {
        const outcome = el('select');
        outcome.setAttribute('aria-label', 'Verified tool outcome');
        for (const [value, label] of [
          ['', 'Outcome unknown — keep paused'],
          ['completed', 'I verified it completed'],
          ['not_executed', 'I verified it was not executed'],
        ]) {
          const o = el('option', label);
          o.value = value;
          outcome.append(o);
        }
        const note = el('textarea');
        note.rows = 3;
        note.maxLength = 4000;
        note.setAttribute('aria-label', 'Tool recovery evidence');
        note.placeholder = 'What did you inspect, and how will you continue?';
        section.append(
          outcome,
          note,
          button('Record verified outcome', async () => {
            if (!outcome.value || note.value.trim().length < 20)
              throw Error(
                'Select a verified outcome and provide the evidence you checked',
              );
            if (item.kind === 'task')
              await call('task-resume', {
                chatId,
                reconciliation: outcome.value,
                approach: note.value,
              });
            else
              await call('recovery-reconcile-journal', {
                chatId,
                runId: item.id,
                pendingId: item.pendingId,
                outcome: outcome.value,
                note: note.value,
              });
            await finish();
          }),
        );
      }
      d.append(section);
    }
    d.append(
      el(
        'p',
        'Recording recovery never retries a command, sends a remote action or starts a model request. Continue explicitly after all blocking reviews are resolved.',
      ),
    );
  }
  function render(parent, { report, chatId, call, refresh, openCapabilities }) {
    if (!parent) return;
    parent.replaceChildren();
    parent.hidden =
      !report ||
      !chatId ||
      (report.source === 'working_conversation' &&
        !report.blockers.length &&
        !report.interrupted.replies &&
        !report.interrupted.task);
    if (parent.hidden) return;
    parent.append(
      el(
        'strong',
        report.canContinue ? 'Recovery status' : 'Recovery review required',
      ),
      el(
        'p',
        report.context.text +
          (report.interrupted.replies
            ? ' · ' +
              report.interrupted.replies +
              ' interrupted replies retained'
            : ''),
      ),
      button('Review recovery report', () =>
        review(chatId, { call, refresh, openCapabilities }),
      ),
    );
    parent.dataset.blocked = String(!report.canContinue);
  }
  window.InferintRecovery = { render, review };
})();
