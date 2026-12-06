import { Connector } from './connector.mjs';
import { tiktokMessage } from './parse.mjs';
import { tiktokGift, tiktokGiftMeta, tiktokViewers } from './alerts-parse.mjs';

// TikTok LIVE chat through TikTok-Live-Connector (AGPL-3.0), exactly like the Pinkie TikTok agent:
// direct connection, signing on Euler Stream's free community tier (limits are per IP, i.e. per user).
let lib = null;
async function loadLib() {
  lib ??= await import('tiktok-live-connector');
  return lib;
}

export class TikTokChat extends Connector {
  constructor(handle, opts) { super('tiktok', handle, opts); this.conn = null; this.generation = 0; this.catalog = new Map(); }

  async run() {
    const gen = ++this.generation;
    const alive = () => !this.stopped && gen === this.generation;
    this.setState('connecting');
    let L;
    try { L = await loadLib(); } catch { this.retry(600, 'error', 'connector_missing'); return; }
    if (!alive()) return;
    const conn = this.conn = new L.TikTokLiveConnection(this.handle, {
      processInitialData: false, enableExtendedGiftInfo: false, fetchRoomInfoOnConnect: true,
    });
    conn.on(L.WebcastEvent.CHAT, ev => { if (conn === this.conn) this.push(tiktokMessage(ev)); });
    conn.on(L.WebcastEvent.GIFT, ev => { if (conn === this.conn) this.alert(tiktokGift(ev, this.catalog)); });
    conn.on(L.WebcastEvent.ROOM_USER, ev => { if (conn === this.conn) this.viewers(tiktokViewers(ev)); });
    conn.on(L.WebcastEvent.STREAM_END, () => { if (conn === this.conn) this.retry(60, 'waiting', 'stream_ended'); });
    conn.on(L.ControlEvent.DISCONNECTED, () => { if (conn === this.conn && this.state === 'connected') this.retry(15, 'connecting'); });
    conn.on(L.ControlEvent.ERROR, () => { /* reported through connect() / DISCONNECTED */ });
    try {
      await conn.connect();
      if (alive() && conn === this.conn) {
        this.connected();
        this.loadCatalog(conn);
      }
    } catch (e) {
      if (!alive() || conn !== this.conn) return;
      // Same slow retries as the agent: they protect the free signing service from reconnect loops.
      const name = e?.name || '';
      if (name === 'UserOfflineError') this.retry(60, 'waiting', 'offline');
      else if (name === 'SignatureRateLimitError') this.retry(300, 'error', 'signing_limit');
      else this.retry(Math.min(300, 30 * 2 ** Math.min(this.failures++, 3)), 'error', 'connection_error');
    }
  }

  // Gift names / pictures for gifts whose message arrives without full details (same idea as the agent).
  async loadCatalog(conn) {
    if (this.catalog.size) return;
    try {
      const raw = await conn.fetchAvailableGifts();
      const list = Array.isArray(raw) ? raw : raw?.gifts || raw?.data?.gifts || [];
      for (const g of list) {
        const meta = tiktokGiftMeta(g);
        if (meta) this.catalog.set(meta.id, meta);
      }
    } catch { /* optional */ }
  }

  close() {
    this.generation++;
    const conn = this.conn;
    this.conn = null;
    if (conn) conn.disconnect().catch(() => {});
  }
}
