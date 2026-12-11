import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULTS = Object.freeze({
  serverUrl: 'https://pinkie.ro/bot',
  enabled: true,            // overlay on/off (hotkey)
  bounds: null,             // {x, y} of the overlay; null = top-right of the primary screen
  width: 420,
  height: 520,
  bgOpacity: 0.55,          // background of each message, 0..1
  fontSize: 17,
  maxMessages: 10,
  lifetime: 45,             // seconds a message stays; 0 = until pushed out
  showIcons: true,
  useColors: true,
  hideFromCapture: true,    // the overlay is for you: OBS / XSplit / Live Studio do not capture it
  autostart: false,
  hotkeyToggle: 'Control+Alt+O',
  hotkeyEdit: 'Control+Alt+P',
  viewerBar: false,         // viewers per platform, top-right corner
  barScale: 1,
  alertsEnabled: true,      // gifts / subs / bits in the centre of the screen
  alertTikTok: true,
  alertTwitch: true,
  alertKick: true,
  alertDuration: 6,         // seconds
  alertScale: 1,
  alertBgOpacity: 0.94,     // background of the alert card, 0..1
  alertBounds: null,        // {x, y}; null = centre of the primary screen
  barBounds: null,          // {x, y}; null = top-right of the primary screen
  kickPusherKey: '',        // empty = ask Kick for its current key (Kick rotates it)
  kickPusherCluster: '',
});

const num = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const str = (v, re, d) => (typeof v === 'string' && re.test(v) ? v : d);

export function sanitize(input, base = DEFAULTS) {
  const s = { ...base };
  const i = input || {};
  if ('serverUrl' in i) s.serverUrl = str(i.serverUrl, /^https:\/\/[^\s/?#]+(\/[^\s?#]*)?$/, base.serverUrl).replace(/\/+$/, '');
  if ('enabled' in i) s.enabled = bool(i.enabled, base.enabled);
  for (const k of ['bounds', 'alertBounds', 'barBounds']) {
    if (!(k in i)) continue;
    const b = i[k];
    s[k] = b && Number.isFinite(b.x) && Number.isFinite(b.y) ? { x: Math.round(b.x), y: Math.round(b.y) } : null;
  }
  if ('width' in i) s.width = Math.round(num(i.width, 220, 1600, base.width));
  if ('height' in i) s.height = Math.round(num(i.height, 120, 1600, base.height));
  if ('bgOpacity' in i) s.bgOpacity = num(i.bgOpacity, 0, 1, base.bgOpacity);
  if ('fontSize' in i) s.fontSize = Math.round(num(i.fontSize, 10, 40, base.fontSize));
  if ('maxMessages' in i) s.maxMessages = Math.round(num(i.maxMessages, 1, 50, base.maxMessages));
  if ('lifetime' in i) s.lifetime = Math.round(num(i.lifetime, 0, 600, base.lifetime));
  for (const k of ['showIcons', 'useColors', 'hideFromCapture', 'autostart', 'viewerBar', 'alertsEnabled',
    'alertTikTok', 'alertTwitch', 'alertKick']) if (k in i) s[k] = bool(i[k], base[k]);
  if ('barScale' in i) s.barScale = Math.round(num(i.barScale, 0.5, 2.5, base.barScale) * 20) / 20;
  if ('alertScale' in i) s.alertScale = Math.round(num(i.alertScale, 0.4, 2.5, base.alertScale) * 20) / 20;
  if ('alertBgOpacity' in i) s.alertBgOpacity = Math.round(num(i.alertBgOpacity, 0, 1, base.alertBgOpacity) * 100) / 100;
  if ('alertDuration' in i) s.alertDuration = Math.round(num(i.alertDuration, 2, 60, base.alertDuration));
  const hk = /^(?:(?:Control|Ctrl|Alt|Shift|Super|CommandOrControl)\+){1,3}(?:[A-Z0-9]|F[1-9]|F1[0-2])$/;
  if ('hotkeyToggle' in i) s.hotkeyToggle = str(i.hotkeyToggle, hk, base.hotkeyToggle);
  if ('hotkeyEdit' in i) s.hotkeyEdit = str(i.hotkeyEdit, hk, base.hotkeyEdit);
  // The key saved by versions before 1.2.1 is the one Kick retired in October 2026: back to automatic.
  if ('kickPusherKey' in i) s.kickPusherKey = i.kickPusherKey === '32cbd69e4b950bf97679' ? '' : str(i.kickPusherKey, /^(?:[a-f0-9]{16,40})?$/, base.kickPusherKey);
  if ('kickPusherCluster' in i) s.kickPusherCluster = str(i.kickPusherCluster, /^(?:[a-z]{2}\d{1,2})?$/, base.kickPusherCluster);
  return s;
}

export class SettingsStore {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, 'settings.json');
    mkdirSync(dir, { recursive: true });
    let saved = {};
    try { if (existsSync(this.file)) saved = JSON.parse(readFileSync(this.file, 'utf8')); } catch { saved = {}; }
    this.data = sanitize(saved);
  }

  get() { return { ...this.data }; }

  update(partial) {
    this.data = sanitize(partial, this.data);
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
    return this.get();
  }
}

// The install token is encrypted with Windows DPAPI (Electron safeStorage) when available.
export class TokenStore {
  constructor(dir, safeStorage) {
    this.file = join(dir, 'install.bin');
    this.safe = safeStorage;
  }

  load() {
    try {
      const buf = readFileSync(this.file);
      if (buf[0] === 0x7b) return JSON.parse(buf.toString('utf8')).token || null; // plain fallback
      return this.safe.decryptString(buf);
    } catch { return null; }
  }

  save(token) {
    const enc = this.safe?.isEncryptionAvailable?.();
    writeFileSync(this.file, enc ? this.safe.encryptString(token) : JSON.stringify({ token }), { mode: 0o600 });
  }
}
