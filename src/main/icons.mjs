import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sniff as mime } from './images.mjs';

// Platform icons shown before each message. Like Pink Live Bot: if you drop the official brand-kit file in
// <userData>/icons/<platform>.png it is used; otherwise the icon each platform serves itself is downloaded once
// (refreshed monthly). Without either, the overlay draws a coloured badge.
const SOURCES = {
  twitch: 'https://www.twitch.tv/favicon.ico',
  youtube: 'https://www.youtube.com/favicon.ico',
  kick: 'https://kick.com/favicon.ico',
  tiktok: 'https://www.tiktok.com/favicon.ico',
};
const MAX_AGE = 30 * 86400 * 1000;
const MAX_BYTES = 256 * 1024;

function dataUrl(file) {
  try {
    const buf = readFileSync(file);
    const m = buf.length <= MAX_BYTES && mime(buf);
    return m ? `data:${m};base64,${buf.toString('base64')}` : null;
  } catch { return null; }
}

export async function loadIcons(dir, fetchFn) {
  mkdirSync(dir, { recursive: true });
  const out = {};
  await Promise.all(Object.entries(SOURCES).map(async ([platform, url]) => {
    const own = join(dir, `${platform}.png`);
    if (existsSync(own)) { out[platform] = dataUrl(own); return; }
    const cached = join(dir, `${platform}.cache`);
    const fresh = existsSync(cached) && Date.now() - statSync(cached).mtimeMs < MAX_AGE;
    if (!fresh) {
      try {
        const r = await fetchFn(url, { headers: { Accept: 'image/*' } });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length <= MAX_BYTES && mime(buf)) writeFileSync(cached, buf);
        }
      } catch { /* keep the old copy or fall back to the badge */ }
    }
    out[platform] = existsSync(cached) ? dataUrl(cached) : null;
  }));
  return out;
}
