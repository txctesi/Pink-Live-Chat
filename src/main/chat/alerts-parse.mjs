// Pure parsers for paid events (gifts, subs, bits, Kicks) and viewer counts. Covered by test/alerts.test.mjs.
//
// Normalized alert event:
//   { platform, id, mergeKey, user, kind: 'gift'|'sub'|'subgift'|'bits'|'kicks',
//     item: { name, image, icon }, count, streak?: { id, count }, detail? }
// `count` is added to an alert with the same mergeKey; `streak.count` is cumulative inside one TikTok streak.
import { cleanText, parseIrcLine } from './parse.mjs';

const NUM = v => (Number.isFinite(Number(v)) ? Number(v) : null);

// ------------------------------------------------------------------ TikTok
const TT_IMAGE_HOST = /(^|\.)(tiktokcdn(-[a-z]+)?\.com|ibyteimg\.com|ttwstatic\.com)$/;

export function safeImage(url, hostRe) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' && hostRe.test(u.hostname) ? u.href : null;
  } catch { return null; }
}

function ttImage(...images) {
  for (const img of images) {
    const list = Array.isArray(img?.urlList) ? img.urlList : Array.isArray(img?.url_list) ? img.url_list : [];
    for (const url of list) {
      const ok = safeImage(url, TT_IMAGE_HOST);
      if (ok) return ok;
    }
  }
  return null;
}

export function tiktokGiftMeta(gift) {
  if (!gift || typeof gift !== 'object') return null;
  const id = String(gift.id ?? '');
  if (!/^\d{1,20}$/.test(id)) return null;
  return {
    id, name: cleanText(gift.name, 60) || null, type: NUM(gift.type),
    coins: NUM(gift.diamondCount ?? gift.diamond_count),
    image: ttImage(gift.image, gift.icon, gift.previewImage),
  };
}

function ttUser(u) {
  const key = [u?.id, u?.idStr, u?.userId].map(v => String(v ?? '')).find(v => v && v !== '0' && v.length < 40)
    || (u?.uniqueId ? `h:${String(u.uniqueId).toLowerCase()}` : null);
  return { key, name: cleanText(u?.nickname || u?.uniqueId || u?.displayId, 64) || 'Anonim' };
}

export function tiktokGift(ev, catalog = new Map()) {
  const id = [ev?.giftId, ev?.gift?.id].map(v => String(v ?? '')).find(v => /^\d{1,20}$/.test(v) && v !== '0');
  if (!id) return null;
  const a = tiktokGiftMeta(ev.gift) || {};
  const b = catalog.get(id) || {};
  const meta = { name: a.name || b.name || 'Cadou', type: a.type ?? b.type ?? null, image: a.image || b.image || null,
    coins: a.coins ?? b.coins ?? null };
  const user = ttUser(ev.user);
  const count = Math.max(1, Math.floor(NUM(ev.repeatCount) || 1));
  const group = ev.groupId && String(ev.groupId) !== '0' ? String(ev.groupId) : null;
  const msgId = ev.common?.msgId ? String(ev.common.msgId) : null;
  const base = {
    platform: 'tiktok', user: user.name, kind: 'gift',
    mergeKey: `tiktok:${user.key || msgId || Math.random()}:gift:${id}`,
    item: { name: meta.name, image: meta.image, icon: 'gift' },
    coins: meta.coins,
  };
  // Streak gifts (type 1) repeat with a growing, cumulative repeatCount inside one groupId.
  if (group && (meta.type === 1 || meta.type === null)) {
    return { ...base, id: null, streak: { id: `${user.key}:${group}`, count }, count: 0 };
  }
  const order = ev.orderId && String(ev.orderId) !== '0' ? String(ev.orderId) : msgId;
  return { ...base, id: order ? `tiktok:${order}` : null, count };
}

export function tiktokViewers(ev) {
  const n = NUM(ev?.total ?? ev?.viewerCount);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

// ------------------------------------------------------------------ Twitch (anonymous IRC tags)
const PLAN = { Prime: 'Prime', 1000: 'Tier 1', 2000: 'Tier 2', 3000: 'Tier 3' };

export function cheerImage(bits) {
  const tier = bits >= 10000 ? 10000 : bits >= 5000 ? 5000 : bits >= 1000 ? 1000 : bits >= 100 ? 100 : 1;
  return `https://d3aqoihi2n8ty8.cloudfront.net/actions/cheer/dark/animated/${tier}/4.gif`;
}

function twitchName(tags, prefix) {
  const login = tags.login || (prefix || '').split('!')[0];
  if (login === 'ananonymousgifter') return { key: 'anon', name: 'Anonim' };
  return { key: tags['user-id'] || login || 'anon', name: cleanText(tags['display-name'] || login, 64) || 'Anonim' };
}

// state: { mystery: Set } kept by the connector so single gifts from a "gift N subs" are not counted twice.
export function twitchAlert(line, state = { mystery: new Set() }) {
  const p = parseIrcLine(line);
  const t = p.tags;
  if (p.command === 'PRIVMSG') {
    const bits = Math.floor(NUM(t.bits) || 0);
    if (bits <= 0) return null;
    const u = twitchName(t, p.prefix);
    return { platform: 'twitch', id: t.id ? `twitch:${t.id}` : null, mergeKey: `twitch:${u.key}:bits`, user: u.name,
      kind: 'bits', item: { name: 'bits', image: cheerImage(bits), icon: 'bits' }, count: bits };
  }
  if (p.command !== 'USERNOTICE') return null;
  const kind = t['msg-id'];
  const u = twitchName(t, p.prefix);
  const id = t.id ? `twitch:${t.id}` : null;
  const plan = PLAN[t['msg-param-sub-plan']] || null;
  if (kind === 'sub' || kind === 'resub') {
    const months = Math.floor(NUM(t['msg-param-cumulative-months']) || 0);
    const detail = [plan, months > 1 ? `${months} luni` : null].filter(Boolean).join(' · ') || null;
    return { platform: 'twitch', id, mergeKey: `twitch:${u.key}:sub:${t.id || Math.random()}`, user: u.name,
      kind: 'sub', item: { name: 'Abonament', image: null, icon: 'star' }, count: 1, detail };
  }
  if (kind === 'submysterygift') {
    const n = Math.max(1, Math.floor(NUM(t['msg-param-mass-gift-count']) || 1));
    if (t['msg-param-community-gift-id']) state.mystery.add(t['msg-param-community-gift-id']);
    if (state.mystery.size > 200) state.mystery = new Set([...state.mystery].slice(-100));
    return { platform: 'twitch', id, mergeKey: `twitch:${u.key}:subgift`, user: u.name, kind: 'subgift',
      item: { name: 'Abonamente cadou', image: null, icon: 'star' }, count: n, detail: plan };
  }
  if (kind === 'subgift') {
    const community = t['msg-param-community-gift-id'];
    if (community && state.mystery.has(community)) return null; // already counted by submysterygift
    const to = cleanText(t['msg-param-recipient-display-name'], 64);
    return { platform: 'twitch', id, mergeKey: `twitch:${u.key}:subgift`, user: u.name, kind: 'subgift',
      item: { name: 'Abonament cadou', image: null, icon: 'star' }, count: 1,
      detail: [plan, to ? `pentru ${to}` : null].filter(Boolean).join(' · ') || null };
  }
  return null;
}

// ------------------------------------------------------------------ Kick (Pusher)
function kickData(frame) {
  let d = frame?.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return null; } }
  return d && typeof d === 'object' ? d : null;
}

// state: { recentGifted: Map(username -> ts) } so recipients of gifted subs are not shown as new subs.
export function kickAlert(frame, state = { recentGifted: new Map() }, now = Date.now()) {
  const ev = String(frame?.event || '');
  const d = kickData(frame);
  if (!d) return null;
  if (ev.endsWith('GiftedSubscriptionsEvent')) {
    const names = Array.isArray(d.gifted_usernames) ? d.gifted_usernames : [];
    for (const n of names) state.recentGifted.set(String(n).toLowerCase(), now);
    const gifter = cleanText(d.gifter_username, 64) || 'Anonim';
    return { platform: 'kick', id: null, mergeKey: `kick:${gifter.toLowerCase()}:subgift`, user: gifter, kind: 'subgift',
      item: { name: 'Abonamente cadou', image: null, icon: 'star' }, count: Math.max(1, names.length) };
  }
  if (ev.endsWith('SubscriptionEvent')) {
    const name = cleanText(d.username, 64);
    if (!name) return null;
    for (const [k, ts] of state.recentGifted) if (now - ts > 30000) state.recentGifted.delete(k);
    if (state.recentGifted.has(name.toLowerCase())) return null;
    const months = Math.floor(NUM(d.months) || 0);
    return { platform: 'kick', id: null, mergeKey: `kick:${name.toLowerCase()}:sub:${now}`, user: name, kind: 'sub',
      item: { name: 'Abonament', image: null, icon: 'star' }, count: 1, detail: months > 1 ? `${months} luni` : null };
  }
  if (/KicksGifted/i.test(ev)) {
    const sender = d.sender || d.user || {};
    const gift = d.gift || {};
    const name = cleanText(sender.username || sender.slug, 64) || 'Anonim';
    const giftName = cleanText(gift.name, 60) || 'Kicks';
    const amount = Math.floor(NUM(gift.amount) || 0);
    return { platform: 'kick', id: d.id ? `kick:${d.id}` : null,
      mergeKey: `kick:${name.toLowerCase()}:kicks:${gift.gift_id || giftName}`, user: name, kind: 'kicks',
      item: { name: giftName, image: null, icon: 'coin' }, count: 1, detail: amount ? `${amount} Kicks` : null };
  }
  return null;
}
