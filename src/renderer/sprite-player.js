"use strict";
// Thin deterministic player. No inference, network access, DOM ownership or audio
// decoding lives here. An inactive/hidden player owns no scheduled frame callback.
((root, factory) => {
  const Player = factory();
  if (typeof module === "object" && module.exports) module.exports = Player;
  else root.InferintSpritePlayer = Player;
})(
  typeof window === "object" ? window : globalThis,
  () =>
    class SpritePlayer {
      constructor({
        draw,
        schedule = (fn, ms) => setTimeout(fn, ms),
        cancel = (id) => clearTimeout(id),
        now = () => performance.now(),
      }) {
        this.draw = draw;
        this.schedule = schedule;
        this.cancel = cancel;
        this.now = now;
        this.enabled = false;
        this.visible = true;
        this.reducedMotion = false;
        this.sheet = null;
        this.timer = null;
        this.epoch = 0;
        this.name = "idle";
        this.priority = 0;
        this.until = Infinity;
      }
      clear() {
        this.epoch++;
        if (this.timer !== null) this.cancel(this.timer);
        this.timer = null;
      }
      set_sheet(sheet) {
        this.clear();
        this.sheet = sheet;
        this.name = "idle";
        this.priority = 0;
        this.started = this.now();
        this.until = Infinity;
        this.tick(this.epoch);
      }
      enable(on) {
        this.enabled = !!on;
        this.stop();
      }
      set_visible(on) {
        if (this.visible === !!on) return;
        this.visible = !!on;
        this.stop();
      }
      set_reduced_motion(on) {
        if (this.reducedMotion === !!on) return;
        this.reducedMotion = !!on;
        this.stop();
      }
      stop() {
        this.clear();
        this.name = "idle";
        this.priority = 0;
        this.started = this.now();
        this.until = Infinity;
        this.tick(this.epoch);
      }
      play_sequence(name, { priority = 0, durationMs = null } = {}) {
        if (this.sheet?.manifest.presentation === "static") return false;
        name = { working: "thinking", warning: "error" }[name] || name;
        if (!this.sheet?.manifest.sequences[name]) return false;
        const time = this.now();
        if (priority < this.priority && time < this.until) return false;
        if (this.name === name && this.priority === priority) {
          if (durationMs !== null)
            this.until = time + Math.max(1, Math.min(durationMs, 60000));
          return true;
        }
        this.clear();
        this.name = name;
        this.priority = priority;
        this.started = time;
        this.until =
          durationMs === null
            ? Infinity
            : time + Math.max(1, Math.min(durationMs, 60000));
        this.tick(this.epoch);
        return true;
      }
      tick(epoch) {
        if (epoch !== this.epoch) return;
        if (!this.enabled || !this.visible || !this.sheet) {
          this.draw(null);
          return;
        }
        const { manifest: m } = this.sheet,
          s = m.sequences[this.name] || m.sequences.idle,
          elapsed = Math.max(0, this.now() - this.started),
          at = Math.floor((elapsed * s.fps) / 1000);
        if (
          this.name !== "idle" &&
          (this.now() >= this.until || (!s.loop && at >= s.frames.length))
        ) {
          this.stop();
          return;
        }
        const frame =
          s.frames[
            s.loop ? at % s.frames.length : Math.min(at, s.frames.length - 1)
          ];
        this.draw({
          image: this.sheet.image,
          frame,
          x: (frame % m.columns) * m.frameWidth,
          y: Math.floor(frame / m.columns) * m.frameHeight,
          width: m.frameWidth,
          height: m.frameHeight,
          name: this.name,
          presentation: m.presentation || "animated",
        });
        if (
          !this.reducedMotion &&
          m.presentation !== "static" &&
          !(s.frames.length === 1 && this.name === "idle")
        ) {
          this.timer = this.schedule(
            () => {
              this.timer = null;
              this.tick(epoch);
            },
            Math.max(16, 1000 / s.fps),
          );
        }
      }
      destroy() {
        this.clear();
        this.enabled = false;
        this.sheet = null;
        this.draw(null);
      }
    },
);
