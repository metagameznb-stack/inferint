'use strict';

// 1. Setup is a reviewable form, not a model-generated command or hidden toggle.
window.InferintLifecycle = {
  async open({ call, refresh, profiles = [] }) {
    const dialog = document.createElement('dialog');
    dialog.className = 'session-dialog lifecycle-dialog';
    const add = (tag, text) => {
      const n = document.createElement(tag);
      if (text) n.textContent = text;
      dialog.append(n);
      return n;
    };
    add('h2', 'Automatic startup and crash restart');
    add(
      'p',
      'Keep Inferint available after Windows sign-in. A small independent monitor can restart the app after a crash or when it is no longer running. It does not repeat interrupted tasks.',
    );
    add(
      'p',
      'Windows boot and sign-in are different. This setup runs as your account after sign-in. It does not install a service that runs before anyone signs in.',
    );
    const status = add('p', 'Loading startup status…');
    status.setAttribute('role', 'status');
    const check = (text, value) => {
      const label = add('label');
      label.className = 'check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = value;
      label.append(input, document.createTextNode(' ' + text));
      return input;
    };
    const current = await call('lifecycle-status');
    const enabled = check(
      'Restart Inferint automatically after an unexpected exit',
      current.enabled,
    );
    const login = check(
      'Start after I sign into Windows',
      current.startAtLogin,
    );
    const label = add('label', 'Related inference server to launch');
    const runner = document.createElement('select');
    runner.setAttribute('aria-label', 'Related inference server');
    label.append(runner);
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'None — attach to servers that are already running';
    runner.append(none);
    for (const p of profiles.filter((p) => p.recover)) {
      const option = document.createElement('option');
      option.value = p.id;
      option.textContent = p.name;
      runner.append(option);
    }
    runner.value = current.runnerProfileId || '';
    add(
      'p',
      'Only saved managed profiles with recovery enabled appear here. Changed executable bytes or launch settings require setup review again. Resource checks and an available loopback port are required before launch.',
    );
    const show = (s) => {
      status.textContent =
        (s.error ? s.error + ' · ' : '') +
        (s.monitor?.message ||
          (s.enabled
            ? s.paused
              ? 'Automatic restart is paused.'
              : 'Automatic restart is enabled.'
            : 'Automatic restart is disabled.'));
    };
    show(current);
    const button = (text, fn) => {
      const b = add('button', text);
      b.type = 'button';
      b.onclick = async () => {
        b.disabled = true;
        try {
          await fn();
        } catch (e) {
          status.textContent = e.message;
        } finally {
          b.disabled = false;
        }
      };
      return b;
    };

    // 2. Preview explains concrete effects. The host asks for native confirmation.
    const preview = add('pre');
    preview.hidden = true;
    let token;
    button('Review startup settings', async () => {
      const plan = await call('lifecycle-prepare', {
        enabled: enabled.checked,
        startAtLogin: login.checked,
        runnerProfileId: runner.value || null,
      });
      token = plan.token;
      preview.textContent = [
        ...plan.effects,
        '',
        ...plan.limits,
        '',
        'Application: ' + plan.executable,
        'Data: ' + plan.dataRoot,
      ].join('\n');
      preview.hidden = false;
      apply.hidden = false;
    });
    const apply = button('Apply reviewed startup settings', async () => {
      const result = await call('lifecycle-apply', { token });
      token = null;
      apply.hidden = true;
      if (result.cancelled)
        status.textContent = 'Setup cancelled; no startup settings applied.';
      else show(result);
      await refresh();
    });
    apply.hidden = true;
    for (const input of [enabled, login, runner])
      input.onchange = () => {
        token = null;
        apply.hidden = true;
        preview.hidden = true;
      };
    button('Pause automatic restart', async () => {
      show(await call('lifecycle-pause'));
      await refresh();
    });
    button('Resume automatic restart', async () => {
      show(await call('lifecycle-resume'));
      await refresh();
    });
    button('Refresh status', async () => show(await call('lifecycle-status')));
    button('Close', () => {
      dialog.close();
      dialog.remove();
    });
    dialog.addEventListener('cancel', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  },
};
