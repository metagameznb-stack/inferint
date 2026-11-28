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
}) {
  const service = new LifecycleService({ store, app });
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
  handle('lifecycle-prepare', (p) => service.prepare(p));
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
        'Run as your Windows account after sign-in. No pre-sign-in system service is installed.\n\n' +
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
  handle('lifecycle-resume', () => {
    const value = service.resume();
    notify();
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
    const admission = await resources.evaluateProfile(
      profile,
      store.state.connections.find((c) => c.base === profile.base) || {},
      [],
      { fresh: true },
    );
    if (admission.feasibility !== 'feasible')
      throw Error(
        'Automatic runner launch paused: resource feasibility is unknown. Review resources and start manually.',
      );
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
