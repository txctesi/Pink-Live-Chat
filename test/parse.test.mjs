import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanText, kickChatroomId, kickMessage, parseIrcLine, tiktokMessage, twitchMessage, youtubeChat, youtubeConfig,
} from '../src/main/chat/parse.mjs';

test('twitch PRIVMSG with tags, escapes and /me', () => {
  const line = '@badge-info=;color=#FF69B4;display-name=Pink\\sFan;id=abc-1;tmi-sent-ts=1 :pinkfan!pinkfan@pinkfan.tmi.twitch.tv PRIVMSG #dj_pinkie :salut chat!';
  const m = twitchMessage(line);
  assert.equal(m.platform, 'twitch');
  assert.equal(m.author, 'Pink Fan');
  assert.equal(m.text, 'salut chat!');
  assert.equal(m.color, '#FF69B4');
  assert.equal(m.id, 'twitch:abc-1');
  const me = twitchMessage(':a!a@a.tmi.twitch.tv PRIVMSG #x :\u0001ACTION dansează\u0001');
  assert.equal(me.text, 'dansează');
  assert.equal(me.author, 'a');
  assert.equal(twitchMessage(':tmi.twitch.tv 001 justinfan :Welcome'), null);
  const bits = twitchMessage('@bits=100;display-name=B;color= :b!b@b PRIVMSG #x :Cheer100 bravo');
  assert.equal(bits.kind, 'super');
  assert.equal(bits.amount, '100 bits');
  assert.equal(bits.color, null);
  assert.equal(parseIrcLine('PING :tmi.twitch.tv').command, 'PING');
});

test('kick pusher chat event', () => {
  const frame = {
    event: 'App\\Events\\ChatMessageEvent', channel: 'chatrooms.1.v2',
    data: JSON.stringify({ id: 'k1', content: 'hai [emote:37226:KEKW] gg', sender: { username: 'Kicker', identity: { color: '#53FC18' } } }),
  };
  const m = kickMessage(frame);
  assert.equal(m.text, 'hai KEKW gg');
  assert.equal(m.author, 'Kicker');
  assert.equal(m.color, '#53FC18');
  assert.equal(kickMessage({ event: 'App\\Events\\UserBannedEvent', data: '{}' }), null);
  assert.equal(kickMessage({ event: 'App\\Events\\ChatMessageEvent', data: 'not json' }), null);
  assert.equal(kickChatroomId({ chatroom: { id: 123 } }), 123);
  assert.equal(kickChatroomId({}), null);
});

test('youtube live_chat config prefers the unfiltered "Live chat" view', () => {
  const page = '"INNERTUBE_API_KEY":"KEY1","INNERTUBE_CLIENT_VERSION":"2.20261201.00.00",'
    + '"liveChatRenderer":{"continuations":[{"invalidationContinuationData":{"continuation":"TOP"}}],'
    + '"header":{"sortFilterSubMenuRenderer":{"subMenuItems":[{"continuation":{"reloadContinuationData":{"continuation":"TOPCHAT"}}},'
    + '{"continuation":{"reloadContinuationData":{"continuation":"ALLCHAT"}}}]}}}';
  assert.deepEqual(youtubeConfig(page), { apiKey: 'KEY1', clientVersion: '2.20261201.00.00', continuation: 'ALLCHAT' });
  const simple = '"INNERTUBE_API_KEY":"K","INNERTUBE_CLIENT_VERSION":"2.1","liveChatRenderer":{"continuations":[{"timedContinuationData":{"continuation":"C1"}}]}';
  assert.equal(youtubeConfig(simple).continuation, 'C1');
  assert.throws(() => youtubeConfig('<html>nothing</html>'), /chat_unavailable/);
});

test('youtube get_live_chat response', () => {
  const json = { continuationContents: { liveChatContinuation: {
    continuations: [{ invalidationContinuationData: { continuation: 'NEXT', timeoutMs: 5000 } }],
    actions: [
      { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'y1', authorName: { simpleText: 'Ana' },
        message: { runs: [{ text: 'bravo ' }, { emoji: { emojiId: '🔥', isCustomEmoji: false } }, { emoji: { emojiId: 'UC/x', isCustomEmoji: true, shortcuts: [':yt:'] } }] } } } } },
      { addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: 'y2', authorName: { simpleText: 'Dan' },
        purchaseAmountText: { simpleText: '10,00 RON' }, message: { runs: [{ text: 'mersi!' }] } } } } },
      { markChatItemAsDeletedAction: {} },
    ],
  } } };
  const r = youtubeChat(json);
  assert.equal(r.ended, false);
  assert.equal(r.continuation, 'NEXT');
  assert.equal(r.messages.length, 2);
  assert.equal(r.messages[0].text, 'bravo 🔥:yt:');
  assert.equal(r.messages[1].kind, 'super');
  assert.equal(r.messages[1].amount, '10,00 RON');
  assert.equal(youtubeChat({}).ended, true);
});

test('tiktok chat event and text cleaning', () => {
  const m = tiktokMessage({ comment: 'salut\n  din\tTikTok', user: { uniqueId: 'dj.pinkie', nickname: 'DJ Pinkie' }, common: { msgId: '77' } });
  assert.equal(m.text, 'salut din TikTok');
  assert.equal(m.author, 'DJ Pinkie');
  assert.equal(m.id, 'tiktok:77');
  assert.equal(tiktokMessage({ comment: '', user: { uniqueId: 'x' } }), null);
  const v2 = tiktokMessage({ content: 'mesaj 2.x', user: { displayId: 'pink.fan', nickname: '' } });
  assert.equal(v2.text, 'mesaj 2.x');
  assert.equal(v2.author, 'pink.fan');
  assert.equal(cleanText('a\u0000b'), 'ab');
  assert.equal(cleanText('x'.repeat(900)).length, 500);
});
