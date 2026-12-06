import { EventEmitter } from 'node:events';
import { KickChat } from './kick.mjs';
import { TikTokChat } from './tiktok.mjs';
import { TwitchChat } from './twitch.mjs';
import { YouTubeChat } from './youtube.mjs';

const OFFLINE_GRACE = 2; // consecutive "offline" status polls before a chat is closed (anti-flapping)

// Keeps exactly one chat connector per verified account that is live right now.
export class ChatManager extends EventEmitter {
  constructor(opts) {
    super();
    this.opts = opts; // { fetch, pusherKey, pusherCluster }
    this.active = new Map(); // key -> { conn, misses, streamId }
    this.seen = new Set();
    this.liveViewers = new Map(); // key -> viewers reported by the chat connection itself (TikTok)
  }

  create(acc) {
    const o = { ...this.opts, videoId: acc.stream_id };
    switch (acc.platform) {
      case 'twitch': return new TwitchChat(acc.handle, o);
      case 'kick': return new KickChat(acc.handle, o);
      case 'youtube': return new YouTubeChat(acc.handle, o);
      case 'tiktok': return new TikTokChat(acc.handle, o);
      default: return null;
    }
  }

  // accounts: status list from the server; only `live === true` ones get a chat.
  sync(accounts) {
    const wanted = new Map();
    for (const a of accounts) if (a.live === true) wanted.set(`${a.platform}:${a.handle}`, a);

    for (const [key, a] of wanted) {
      const cur = this.active.get(key);
      if (cur && a.platform === 'youtube' && a.stream_id && cur.streamId !== a.stream_id) this.drop(key);
      else if (cur) { cur.misses = 0; continue; }
      const conn = this.create(a);
      if (!conn) continue;
      conn.on('message', m => this.dedupe(m) && this.emit('message', m));
      conn.on('state', s => this.emit('state', s));
      conn.on('alert', ev => this.emit('alert', ev));
      conn.on('viewers', v => { this.liveViewers.set(v.key, v.viewers); this.emit('viewers', v); });
      this.active.set(key, { conn, misses: 0, streamId: a.stream_id || null });
      conn.start();
    }
    for (const [key, cur] of this.active) {
      if (wanted.has(key)) continue;
      // Unknown (server error, `live: null`) keeps the chat; a real "offline" closes it after the grace.
      const acc = accounts.find(a => `${a.platform}:${a.handle}` === key);
      const removed = !acc;
      if (removed || (acc.live === false && ++cur.misses >= OFFLINE_GRACE)) this.drop(key);
    }
    this.emit('changed');
  }

  dedupe(m) {
    if (this.seen.has(m.id)) return false;
    this.seen.add(m.id);
    if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-1000));
    return true;
  }

  drop(key) {
    const cur = this.active.get(key);
    if (!cur) return;
    this.active.delete(key);
    this.liveViewers.delete(key);
    cur.conn.stop();
    cur.conn.removeAllListeners();
    this.emit('state', { key, state: 'stopped', error: null });
  }

  stopAll() {
    for (const key of [...this.active.keys()]) this.drop(key);
    this.emit('changed');
  }

  get liveCount() { return this.active.size; }

  states() {
    const out = {};
    for (const [key, { conn }] of this.active) out[key] = { state: conn.state, error: conn.error };
    return out;
  }
}
