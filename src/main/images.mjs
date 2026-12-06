// Remote images for alerts (TikTok gift pictures, Twitch cheer GIFs), downloaded in the main process and
// handed to the renderer as data: URLs, so the overlay pages keep a strict CSP (img-src data:).
const ALLOWED = [
  /(^|\.)(tiktokcdn(-[a-z]+)?\.com|ibyteimg\.com|ttwstatic\.com)$/,
  /^d3aqoihi2n8ty8\.cloudfront\.net$/,
];
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_ENTRIES = 300;

export function sniff(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  if (buf.length >= 3 && buf.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (buf.length >= 6 && buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export class ImageCache {
  constructor(fetchFn) {
    this.fetch = fetchFn;
    this.cache = new Map();   // url -> data URL | null
    this.pending = new Map(); // url -> Promise
  }

  allowed(url) {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' && ALLOWED.some(re => re.test(u.hostname));
    } catch { return false; }
  }

  peek(url) { return url ? this.cache.get(url) ?? null : null; }

  get(url) {
    if (!url || !this.allowed(url)) return Promise.resolve(null);
    if (this.cache.has(url)) return Promise.resolve(this.cache.get(url));
    if (this.pending.has(url)) return this.pending.get(url);
    const p = (async () => {
      let data = null;
      try {
        const r = await this.fetch(url, { headers: { Accept: 'image/*' } });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          const mime = buf.length <= MAX_BYTES && sniff(buf);
          if (mime) data = `data:${mime};base64,${buf.toString('base64')}`;
        }
      } catch { data = null; }
      this.cache.set(url, data);
      if (this.cache.size > MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value);
      this.pending.delete(url);
      return data;
    })();
    this.pending.set(url, p);
    return p;
  }
}
