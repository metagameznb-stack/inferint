'use strict';

// 1. Desktop adapter: native confirmation, notification-area controls and pulse.
// The service owns policy; this module only joins it to Electron and runner APIs.
const { LifecycleService } = require('./service.cjs');

function createLifecycle({
  store,
  app,
  handle,
  dialog,
  window,
  emit,
  startRunner,
  resources,
  running,
  protectedStorage,
  background=false,
  busy=()=>false,
}) {
  const service = new LifecycleService({ store, app, protectedStorage });
  let timer,
    tray,
    lastError,
    closed = false;
  const show = () => {
    window()?.show();
    window()?.focus();
  };
  const notify = () => {
    updateTray();
    emit();
  };

  // 2. The monitor is independent. Closing the desktop window keeps it alive;
  // Quit and pause is a separate, explicit operation, never an accidental retry.
  function updateTray() {
    if(background)return;
    const { Tray, Menu, nativeImage } = require('electron');
    if (!service.status().enabled) {
      tray?.destroy();
      tray = null;
      return;
    }
    if (!tray) {
      // A small local bitmap avoids a downloaded icon or decoder-dependent asset.
      const pixels = Buffer.alloc(16 * 16 * 4);
      for (let i = 0; i < pixels.length; i += 4) {
        pixels[i] = 180;
        pixels[i + 1] = 120;
        pixels[i + 2] = 60;
        pixels[i + 3] = 255;
      }
      const icon = nativeImage.createFromBitmap(pixels, {
        width: 16,
        height: 16,
      });
      tray = new Tray(icon);
      tray.setToolTip('Inferint — automatic restart');
      tray.on('double-click', show);
    }
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Inferint', click: show },
        {
          label: service.status().paused
            ? 'Resume automatic restart'
            : 'Pause automatic restart',
          click: () => {
            try {
              if (service.status().paused) service.resume();
              else service.pause();
              notify();
            } catch (error) {
              dialog.showErrorBox(
                'Automatic restart needs review',
                error.message,
              );
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Quit Inferint and pause automatic restart',
          click: () => {
            service.pause();
            app.quit();
          },
        },
      ]),
    );
  }

  handle('lifecycle-status', () => service.status());
  handle('lifecycle-prepare', async (p) => {
    const review = service.prepare(p);
    if (p.enabled && p.runnerProfileId) {
      const profile = store.state.profiles.find(
        (row) => row.id === p.runnerProfileId,
      );
      const admission = await require('./startup-admission.cjs').admit(
        resources,
        profile,
        store.state.connections.find((c) => c.base === profile.base) || {},
      );
      if (!admission.allowed)
        throw Error(
          'Automatic server startup is not admitted: ' + admission.reason,
        );
      const pending = service.previews.get(review.token);
      if (!pending)
        throw Error('Startup preview changed during resource checks');
      pending.plan.startupEvidence = {
        method: admission.method,
        artifactFingerprint: admission.artifactFingerprint || null,
        engineFingerprint: admission.engineFingerprint || null,
        hardwareFingerprint: admission.hardwareFingerprint || null,
      };
      review.effects.push(
        admission.confidence === 'estimated'
          ? 'Server startup uses the bounded native memory estimate; this is not full workload qualification.'
          : 'Server startup passes the shared resource solver.',
      );
    }
    return review;
  });
  handle('lifecycle-apply', async ({ token }) => {
    const preview = service.previews.get(token);
    if (!preview) throw Error('Startup preview expired');
    const answer = await dialog.showMessageBox(window(), {
      type: 'question',
      title: 'Configure Inferint startup',
      buttons: ['Cancel', 'Apply startup settings'],
      defaultId: 0,
      cancelId: 0,
      message: 'Change automatic startup and crash restart?',
      detail:
        (preview.plan.launchMode==='headless'?'Run background chat through the saved portal without a desktop window. Wait for OS-protected storage to unlock. Stop background mode before opening this profile in the desktop app.\n\n':'Run as your current account after desktop sign-in.\n\n') +
        'No interrupted task is replayed.\n' +
        (process.platform==='win32'&&(preview.plan.startAtBoot||service.policy()?.startAtBoot)?'Windows will request administrator approval. Boot setup also asks for this account’s password on the Windows secure desktop. Windows stores the task credential; Inferint does not save it. The app and server run with normal account permissions.\n\n':'') +
        (preview.plan.runner
          ? 'Selected runner launch is also authorized after resource checks.\n'
          : 'No additional runner is selected.\n') +
        'Interrupted tasks and uncertain actions remain paused for review.',
    });
    if (answer.response !== 1) return { cancelled: true };
    const result = await service.apply(token);
    notify();
    return result;
  });
  handle('lifecycle-pause', () => {
    const value = service.pause();
    notify();
    return value;
  });
  handle('lifecycle-resume', (p={}) => {
    if(p.returnToBackground&&(background||service.policy()?.launchMode!=='headless'||busy()))throw Error('Finish active work and review background startup before switching');
    const value = service.resume();
    notify();
    if(p.returnToBackground)app.quit();
    return value;
  });

  // 3. Related-server launch has its own gate. A foreign/orphaned listener is
  // left intact; the existing connection may attach through normal discovery.
  async function startRelatedRunner() {
    if (closed) return;
    const profile = service.approvedRunner();
    if (!profile || running.has(profile.id)) return;
    if (
      !(await require('../deployment/providers.cjs').portFree(
        Number(new URL(profile.base).port),
      ))
    ) {
      store.audit('lifecycle.runner.already_listening', { id: profile.id });
      return; // Do not kill, adopt or duplicate an existing server.
    }
    const admission = await require('./startup-admission.cjs').admit(
      resources,
      profile,
      store.state.connections.find((c) => c.base === profile.base) || {},
    );
    if (!admission.allowed)
      throw Error(
        'Automatic runner launch paused: resource feasibility is unknown. Review resources and start manually.',
      );
    if (admission.method === 'bounded-native-portfolio-startup/1') {
      const expected = service.policy()?.startupEvidence;
      if (
        !expected ||
        [
          'method',
          'artifactFingerprint',
          'engineFingerprint',
          'hardwareFingerprint',
        ].some((k) => expected[k] !== admission[k])
      )
        throw Error(
          'Automatic server startup evidence changed. Review startup setup again.',
        );
    }
    store.audit('lifecycle.runner.admitted', {
      id: profile.id,
      method: admission.method,
      confidence: admission.confidence || 'shared-solver',
      artifactFingerprint: admission.artifactFingerprint || null,
      engineFingerprint: admission.engineFingerprint || null,
    });
    if (
      !(await require('../deployment/providers.cjs').portFree(
        Number(new URL(profile.base).port),
      ))
    )
      throw Error('Runner port changed during startup checks');
    if (service.approvedRunner()?.id !== profile.id)
      throw Error('Automatic runner grant changed during startup');
    if (closed) return;
    startRunner(profile);
  }

  // 4. Optional startup failures stay visible without preventing crash review.
  function pulse() {
    try {
      service.heartbeat();
      lastError = null;
    } catch (error) {
      service.error = error.message;
      if (lastError !== error.message) {
        store.audit('lifecycle.needs_review', { message: error.message });
        lastError = error.message;
      }
    }
  }
  return {
    service,
    sessionEnding: () => service.sessionEnding(),
    status: () => service.status(),
    startRelatedRunner,
    start() {
      closed = false;
      pulse();
      try {
        service.startMonitor();
        updateTray();
      } catch (error) {
        service.error = error.message;
      }
      timer = setInterval(pulse, 5000);
      timer.unref();
    },
    hideOnClose() {
      const p = service.status();
      // A runner/resource warning should stay reviewable in the running app.
      // Hide only when a real notification-area control can reopen the window.
      return p.enabled && !!tray;
    },
    close() {
      closed = true;
      clearInterval(timer);
      tray?.destroy();
      tray = null;
    },
  };
}

module.exports = { createLifecycle };
