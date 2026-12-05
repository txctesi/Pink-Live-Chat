import { Connector } from './connector.mjs';
import { youtubeChat, youtubeConfig } from './parse.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'SOCS=CAI; CONSENT=YES+cb' };

// YouTube live chat the way the browser reads it (live_chat page + youtubei get_live_chat). No API quota.
export class YouTubeChat extends Connector {
  constructor(handle, opts) {
    super('youtube', handle, opts);
    this.videoId = opts.videoId;
    this.generation = 0;
  }

  async run() {
    const gen = ++this.generation;
    const alive = () => !this.stopped && gen === this.generation;
    this.setState('connecting');
    if (!/^[A-Za-z0-9_-]{11}$/.test(this.videoId || '')) { this.retry(60, 'waiting', 'no_video'); return; }
    let cfg;
    try {
      const r = await fetch(`https://www.youtube.com/live_chat?is_popout=1&v=${this.videoId}`, { headers: HEADERS });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      cfg = youtubeConfig(await r.text());
    } catch (e) {
      if (alive()) this.retry(e.code === 'chat_disabled' ? 300 : null, 'error', e.code || 'chat_unavailable');
      return;
    }
    let continuation = cfg.continuation;
    let first = true; // the first reply repeats recent history: do not show it
    const context = { client: { clientName: 'WEB', clientVersion: cfg.clientVersion, hl: 'en', gl: 'US' } };
    while (alive()) {
      let res;
      try {
        const r = await fetch(`https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${cfg.apiKey}&prettyPrint=false`, {
          method: 'POST',
          headers: { ...HEADERS, 'Content-Type': 'application/json', Origin: 'https://www.youtube.com' },
          body: JSON.stringify({ context, continuation }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        res = youtubeChat(await r.json());
      } catch {
        if (alive()) this.retry(null, 'error', 'poll_failed');
        return;
      }
      if (!alive()) return;
      if (res.ended) { this.retry(60, 'waiting', 'stream_ended'); return; }
      if (this.state !== 'connected') this.connected();
      if (!first) for (const m of res.messages) this.push(m);
      first = false;
      continuation = res.continuation;
      const wait = Math.max(1000, Math.min(res.timeoutMs || 2000, 3000));
      await new Promise(done => { this.timer = setTimeout(done, wait); });
    }
  }

  close() { this.generation++; }
}
