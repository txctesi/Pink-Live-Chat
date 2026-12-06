import WebSocket from 'ws';
import { Connector } from './connector.mjs';
import { kickChatroomId, kickMessage } from './parse.mjs';
import { kickAlert } from './alerts-parse.mjs';

// Kick chat: the chatroom id comes from kick.com/api/v2/channels/<slug> (fetched with Chromium's network
// stack, which Kick's Cloudflare accepts), then the public Pusher WebSocket that kick.com itself uses.
export class KickChat extends Connector {
  constructor(handle, opts) {
    super('kick', handle, opts);
    this.ws = null;
    this.chatroom = null;
    this.channelId = null;
    this.alertState = { recentGifted: new Map() };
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
    const key = this.opts.pusherKey || '32cbd69e4b950bf97679';
    const cluster = this.opts.pusherCluster || 'us2';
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
        case 'pusher:error':
          this.retry(null, 'error', 'pusher_error');
          break;
        default:
          this.push(kickMessage(frame));
          this.alert(kickAlert(frame, this.alertState));
      }
    });
    ws.on('close', () => { if (ws === this.ws) this.retry(null, 'error', 'disconnected'); });
    ws.on('error', () => { /* close follows */ });
  }

  close() {
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.removeAllListeners('close'); ws.on('error', () => {}); ws.terminate(); }
  }
}
