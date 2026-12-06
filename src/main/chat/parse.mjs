// Pure parsers for the chat sources (no network, no Electron) — covered by test/parse.test.mjs.

const COLOR = /^#[0-9a-fA-F]{6}$/;
let seq = 0;

export function cleanText(value, max = 500) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function message(platform, author, text, { color = null, kind = 'chat', amount = null, id = null } = {}) {
  const t = cleanText(text);
  const a = cleanText(author, 64);
  if (!t || !a) return null;
  return {
    id: id ? `${platform}:${id}` : `${platform}:local:${Date.now()}:${++seq}`,
    platform, author: a, text: t,
    color: color && COLOR.test(color) ? color : null,
    kind, amount: amount ? cleanText(amount, 32) : null,
    ts: Date.now(),
  };
}

// ------------------------------------------------------------------ Twitch IRC
const TAG_ESC = { ':': ';', s: ' ', '\\': '\\', r: '\r', n: '\n' };

export function parseIrcTags(raw) {
  const tags = {};
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    const key = i < 0 ? part : part.slice(0, i);
    const val = i < 0 ? '' : part.slice(i + 1).replace(/\\(.)/g, (_, c) => TAG_ESC[c] ?? c);
    if (key) tags[key] = val;
  }
  return tags;
}

export function parseIrcLine(line) {
  let rest = line;
  let tags = {};
  let prefix = null;
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    tags = parseIrcTags(rest.slice(1, sp));
    rest = rest.slice(sp + 1);
  }
  if (rest.startsWith(':')) {
    const sp = rest.indexOf(' ');
    prefix = rest.slice(1, sp);
    rest = rest.slice(sp + 1);
  }
  let trailing = null;
  const ti = rest.indexOf(' :');
  if (ti >= 0) {
    trailing = rest.slice(ti + 2);
    rest = rest.slice(0, ti);
  } else if (rest.startsWith(':')) {
    trailing = rest.slice(1);
    rest = '';
  }
  const parts = rest.split(' ').filter(Boolean);
  return { tags, prefix, command: (parts.shift() || '').toUpperCase(), params: parts, trailing };
}

export function twitchMessage(line) {
  const p = parseIrcLine(line);
  if (p.command !== 'PRIVMSG' || p.trailing == null) return null;
  let text = p.trailing;
  const action = /^\u0001ACTION (.*)\u0001$/.exec(text);
  if (action) text = action[1];
  const nick = (p.prefix || '').split('!')[0];
  const bits = Number(p.tags.bits || 0);
  return message('twitch', p.tags['display-name'] || nick, text, {
    color: p.tags.color || null, id: p.tags.id || null,
    kind: bits > 0 ? 'super' : 'chat', amount: bits > 0 ? `${bits} bits` : null,
  });
}

// ------------------------------------------------------------------ Kick (Pusher)
export function kickEmotes(text) {
  return String(text ?? '').replace(/\[emote:\d+:([^\]]+)\]/g, '$1');
}

export function kickMessage(frame) {
  // frame: the parsed Pusher envelope {event, data (JSON string), channel}
  if (!frame || frame.event !== 'App\\Events\\ChatMessageEvent') return null;
  let data = frame.data;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { return null; }
  }
  if (!data || typeof data !== 'object') return null;
  const sender = data.sender || {};
  return message('kick', sender.username || sender.slug, kickEmotes(data.content), {
    color: sender.identity?.color || null, id: data.id || null,
  });
}

export function kickChatroomId(channelJson) {
  const id = channelJson?.chatroom?.id ?? channelJson?.chatroom_id;
  return Number.isSafeInteger(Number(id)) && Number(id) > 0 ? Number(id) : null;
}

// ------------------------------------------------------------------ YouTube (live_chat page + innertube)
function firstMatch(re, text) {
  const m = re.exec(text);
  return m ? m[1] : null;
}

export function youtubeConfig(page) {
  const apiKey = firstMatch(/"INNERTUBE_API_KEY":"([^"]+)"/, page);
  const clientVersion = firstMatch(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/, page)
    || firstMatch(/"clientVersion":"([^"]+)"/, page);
  // Prefer the unfiltered "Live chat" view (2nd item of the sort menu) over the default "Top chat".
  let continuation = null;
  const menu = page.indexOf('"sortFilterSubMenuRenderer"');
  if (menu >= 0) {
    const reloads = [...page.slice(menu, menu + 20000).matchAll(/"reloadContinuationData":\{"continuation":"([^"]+)"/g)];
    if (reloads.length >= 2) continuation = reloads[1][1];
  }
  if (!continuation) {
    const lc = page.indexOf('"liveChatRenderer"');
    if (lc >= 0) continuation = firstMatch(/"continuation":"([^"]+)"/, page.slice(lc));
  }
  if (!apiKey || !clientVersion || !continuation) {
    const disabled = /"conversationBar":\{"conversationBarRenderer"/.test(page) || /chat is disabled/i.test(page);
    const err = new Error(disabled ? 'chat_disabled' : 'chat_unavailable');
    err.code = err.message;
    throw err;
  }
  return { apiKey, clientVersion, continuation };
}

export function ytRuns(runs) {
  if (!Array.isArray(runs)) return '';
  return runs.map(r => {
    if (typeof r.text === 'string') return r.text;
    const e = r.emoji;
    if (!e) return '';
    if (!e.isCustomEmoji && e.emojiId) return e.emojiId;
    return e.shortcuts?.[0] || e.searchTerms?.[0] || '';
  }).join('');
}

function ytItem(item) {
  const text = item.liveChatTextMessageRenderer;
  if (text) return message('youtube', text.authorName?.simpleText, ytRuns(text.message?.runs), { id: text.id });
  const paid = item.liveChatPaidMessageRenderer;
  if (paid) {
    return message('youtube', paid.authorName?.simpleText, ytRuns(paid.message?.runs) || '💸', {
      id: paid.id, kind: 'super', amount: paid.purchaseAmountText?.simpleText || null,
    });
  }
  const member = item.liveChatMembershipItemRenderer;
  if (member) {
    const t = ytRuns(member.message?.runs) || ytRuns(member.headerSubtext?.runs) || 'membru nou';
    return message('youtube', member.authorName?.simpleText, t, { id: member.id, kind: 'super' });
  }
  return null;
}

export function youtubeChat(json) {
  const c = json?.continuationContents?.liveChatContinuation;
  if (!c) return { ended: true, messages: [], continuation: null, timeoutMs: 0 };
  const cont = (c.continuations || [])[0] || {};
  const data = cont.invalidationContinuationData || cont.timedContinuationData || cont.reloadContinuationData || null;
  const messages = [];
  for (const a of c.actions || []) {
    const item = a.addChatItemAction?.item;
    if (!item) continue;
    const m = ytItem(item);
    if (m) messages.push(m);
  }
  return { ended: !data?.continuation, messages, continuation: data?.continuation || null, timeoutMs: data?.timeoutMs || 0 };
}

// ------------------------------------------------------------------ TikTok (tiktok-live-connector chat event)
export function tiktokMessage(event) {
  const u = event?.user || {};
<<<<<<< Updated upstream
    return message('tiktok', u.nickname || u.uniqueId || u.displayId, event?.content ?? event?.comment, {
=======
  // tiktok-live-connector 2.x puts the text in `content` (1.x used `comment`)
  return message('tiktok', u.nickname || u.uniqueId || u.displayId, event?.content ?? event?.comment, {
>>>>>>> Stashed changes
    id: event?.common?.msgId ? String(event.common.msgId) : (event?.msgId ? String(event.msgId) : null),
  });
}
