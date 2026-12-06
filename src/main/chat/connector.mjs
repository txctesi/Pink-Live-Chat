import { EventEmitter } from 'node:events';

// Base class: one chat source for one account. Emits 'message' (normalized) and 'state'.
// States: connecting | connected | waiting (offline / retry later) | error | stopped
export class Connector extends EventEmitter {
  constructor(platform, handle, opts = {}) {
    super();
    this.platform = platform;
    this.handle = handle;
    this.opts = opts;
    this.state = 'stopped';
    this.error = null;
    this.stopped = true;
    this.failures = 0;
    this.timer = null;
  }

  get key() { return `${this.platform}:${this.handle}`; }

  setState(state, error = null) {
    this.state = state;
    this.error = error;
    this.emit('state', { key: this.key, state, error });
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.failures = 0;
    this.run();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    try { this.close(); } catch { /* already closed */ }
    this.setState('stopped');
  }

  // Retry with exponential backoff (or a fixed delay), never while stopped.
  retry(seconds = null, state = 'error', error = null) {
    if (this.stopped) return;
    try { this.close(); } catch { /* already closed */ }
    const delay = seconds ?? Math.min(120, 3 * 2 ** Math.min(this.failures++, 5));
    this.setState(state, error);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; if (!this.stopped) this.run(); },
      (delay + Math.random() * 2) * 1000);
  }

  connected() {
    this.failures = 0;
    this.setState('connected');
  }

  push(msg) {
    if (msg && !this.stopped) this.emit('message', msg);
  }

  alert(ev) {
    if (ev && !this.stopped) this.emit('alert', ev);
  }

  viewers(n) {
    if (Number.isSafeInteger(n) && n >= 0 && !this.stopped) this.emit('viewers', { key: this.key, viewers: n });
  }

  // Implemented by subclasses
  run() {}
  close() {}
}
