import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { Connector } from './connector.mjs';
import { kickChatroomId, kickMessage } from './parse.mjs';
import { kickAlert } from './alerts-parse.mjs';

// Kick retired its Pusher key 32cbd69e4b950bf97679 in October 2026 (Pusher answers 4001 "App key not in this
// cluster"). kick.com's web client now asks web.kick.com which realtime provider and key to use; we accept only
// Pusher. If Kick can't be asked, the key Kick gave in October 2026 is used, and Kick is asked again next time.
// A key typed in Settings → Avansat still wins.
export const KICK_RETIRED_KEY = '32cbd69e4b950bf97679';
const KICK_FALLBACK = { key: '34bf7a0ff419a2a775b9', cluster: 'us2' };
export async function kickRealtime(fetch) {
  const r = await fetch('https://web.kick.com/api/v1/realtime/connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ client: { id: randomUUID(), type: 'web' }, capabilities: { accepted_providers: ['pusher'] } }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = await r.json();
  const pusher = (body?.data?.connections || []).find(c => c?.provider === 'pusher');
  const key = String(pusher?.app_key || ''), cluster = String(pusher?.cluster || '');
  // Both end up in the WebSocket address: accept only the plain shapes Pusher uses.
  if (!/^[a-f0-9]{16,40}$/i.test(key) || !/^[a-z0-9-]{2,20}$/.test(cluster)) throw new Error('no pusher connection');
  return { key, cluster };
}

// Kick chat: the chatroom id comes from kick.com/api/v2/channels/<slug> (fetched with Chromium's network
// stack, which Kick's Cloudflare accepts), then the public Pusher WebSocket that kick.com itself uses.
export class KickChat extends Connector {
  constructor(handle, opts) {
    super('kick', handle, opts);
    this.ws = null;
    this.chatroom = null;
    this.channelId = null;
    this.alertState = { recentGifted: new Map() };
    this.realtime = null;
  }

  async run() {
    this.setState('connecting');
    if (!this.chatroom) {
      try {
        const r = await this.opts.fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(this.handle)}`,
          { headers: { Accept: 'application/json' } });
        if (r.status === 404) { this.retry(600, 'error', 'channel_not_found'); return; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const info = await r.json();
        this.chatroom = kickChatroomId(info);
        this.channelId = Number.isSafeInteger(Number(info?.id)) ? Number(info.id) : null;
        if (!this.chatroom) throw new Error('no chatroom');
      } catch (e) {
        if (!this.stopped) this.retry(null, 'error', 'chatroom_lookup_failed');
        return;
      }
    }
    if (this.stopped) return;
    const manual = this.opts.pusherKey && this.opts.pusherKey !== KICK_RETIRED_KEY;
    if (!manual && !this.realtime) {
      try { this.realtime = await kickRealtime(this.opts.fetch); } catch { this.realtime = KICK_FALLBACK; }
      if (this.stopped) return;
    }
    const key = manual ? this.opts.pusherKey : this.realtime.key;
    const cluster = manual ? (this.opts.pusherCluster || 'us2') : this.realtime.cluster;
    const ws = this.ws = new WebSocket(
      `wss://ws-${cluster}.pusher.com/app/${key}?protocol=7&client=js&version=8.4.0&flash=false`,
      { handshakeTimeout: 15000 });
    const send = obj => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); };
    ws.on('message', raw => {
      if (ws !== this.ws) return;
      let frame;
      try { frame = JSON.parse(raw.toString()); } catch { return; }
      switch (frame.event) {
        case 'pusher:connection_established':
          // chat + subs on chatrooms.<id>.v2; gifts (Kicks) and some channel events on the other two
          for (const channel of [`chatrooms.${this.chatroom}.v2`, `chatroom_${this.chatroom}`,
            ...(this.channelId ? [`channel.${this.channelId}`] : [])]) {
            send({ event: 'pusher:subscribe', data: { auth: '', channel } });
          }
          break;
        case 'pusher_internal:subscription_succeeded':
          if (this.state !== 'connected') this.connected();
          break;
        case 'pusher:ping':
          send({ event: 'pusher:pong', data: {} });
          break;
        case 'pusher:error': {
          // 4001/4003: this key is no longer Kick's; ask Kick for the current one on the next try.
          let code = null;
          try { code = Number((typeof frame.data === 'string' ? JSON.parse(frame.data) : frame.data)?.code); } catch { /* no code */ }
          if (code === 4001 || code === 4003) { this.realtime = null; this.retry(5, 'error', 'key_rotated'); }
          else if (code >= 4000 && code < 4100) this.retry(null, 'error', 'pusher_error');
          break;
        }
        default:
          this.push(kickMessage(frame));
          this.alert(kickAlert(frame, this.alertState));
      }
    });
    ws.on('close', () => {
      if (ws !== this.ws) return;
      if (this.state !== 'connected') this.realtime = null;   // closed before it ever worked: ask Kick again
      this.retry(null, 'error', 'disconnected');
    });
    ws.on('error', () => { /* close follows */ });
  }

  close() {
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.removeAllListeners('close'); ws.on('error', () => {}); ws.terminate(); }
  }
}
