import { EventEmitter } from 'node:events';
import { cheerImage } from './chat/alerts-parse.mjs';

// One alert on screen at a time. A new event with the same mergeKey as the alert on screen (or one waiting)
// raises its counter instead of adding another alert: 10 roses in a row show once as "Rose x10".
// Emits: 'show' (view), 'update' (view), 'hide' (id).
export class AlertQueue extends EventEmitter {
  constructor({ durationMs = 6000, gapMs = 700, maxQueue = 40 } = {}) {
    super();
    this.durationMs = durationMs;
    this.gapMs = gapMs;
    this.maxQueue = maxQueue;
    this.queue = [];
    this.current = null;
    this.timer = null;
    this.seq = 0;
    this.seen = new Set();
  }

  setDuration(ms) { this.durationMs = ms; }

  push(ev) {
    if (!ev || !ev.mergeKey) return;
    if (ev.id) {
      if (this.seen.has(ev.id)) return;
      this.seen.add(ev.id);
      if (this.seen.size > 3000) this.seen = new Set([...this.seen].slice(-1500));
    }
    const target = this.current?.mergeKey === ev.mergeKey ? this.current : this.queue.find(a => a.mergeKey === ev.mergeKey);
    if (target) {
      if (!this.apply(target, ev)) return;
      if (target === this.current) {
        this.emit('update', this.view(target));
        this.schedule(); // keep it on screen while the gifts keep coming
      }
      return;
    }
    const alert = {
      id: ++this.seq, mergeKey: ev.mergeKey, platform: ev.platform, user: ev.user, kind: ev.kind,
      item: { ...ev.item }, detail: ev.detail || null, base: 0, streaks: new Map(), count: 0,
    };
    this.apply(alert, ev);
    if (alert.count <= 0) return;
    this.queue.push(alert);
    if (this.queue.length > this.maxQueue) this.queue.shift();
    this.pump();
  }

  apply(a, ev) {
    const before = a.count;
    if (ev.streak) {
      const prev = a.streaks.get(ev.streak.id) || 0;
      a.streaks.set(ev.streak.id, Math.max(prev, ev.streak.count));
    } else {
      a.base += ev.count || 0;
    }
    let total = a.base;
    for (const n of a.streaks.values()) total += n;
    a.count = total;
    if (!a.item.image && ev.item?.image) a.item.image = ev.item.image;
    if (ev.detail) a.detail = ev.detail;
    return a.count !== before;
  }

  view(a) {
    const item = { ...a.item };
    if (a.kind === 'bits') item.image = cheerImage(a.count);
    return { id: a.id, platform: a.platform, user: a.user, kind: a.kind, item, count: a.count, detail: a.detail };
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(), this.durationMs);
  }

  pump() {
    if (this.current || this.waiting) return;
    const next = this.queue.shift();
    if (!next) return;
    this.current = next;
    this.emit('show', this.view(next));
    this.schedule();
  }

  finish() {
    const done = this.current;
    this.current = null;
    if (done) this.emit('hide', done.id);
    this.waiting = true; // short gap so the next alert is not glued to the previous one
    setTimeout(() => { this.waiting = false; this.pump(); }, this.gapMs);
  }

  clear() {
    clearTimeout(this.timer);
    this.queue = [];
    if (this.current) this.emit('hide', this.current.id);
    this.current = null;
  }

  get busy() { return Boolean(this.current) || this.queue.length > 0; }
}
