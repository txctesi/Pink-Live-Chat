import assert from 'node:assert/strict';
import test from 'node:test';
import { AlertQueue } from '../src/main/alerts.mjs';
import { cheerImage, kickAlert, tiktokGift, tiktokViewers, twitchAlert } from '../src/main/chat/alerts-parse.mjs';

const rose = { id: '5655', name: 'Rose', type: 1, diamondCount: 1,
  image: { urlList: ['https://p16-webcast.tiktokcdn.com/img/rose.png~tplv.webp'] } };

test('tiktok streak gift is cumulative inside its group', () => {
  const ev = tiktokGift({ giftId: '5655', gift: rose, repeatCount: 7, groupId: '99', user: { id: '1', nickname: 'Ana' } });
  assert.equal(ev.user, 'Ana');
  assert.equal(ev.item.name, 'Rose');
  assert.equal(ev.item.image, 'https://p16-webcast.tiktokcdn.com/img/rose.png~tplv.webp');
  assert.deepEqual(ev.streak, { id: '1:99', count: 7 });
  assert.equal(ev.mergeKey, 'tiktok:1:gift:5655');
});

test('tiktok non-streak gift uses catalog and rejects foreign image hosts', () => {
  const catalog = new Map([['77', { name: 'Galaxy', type: 2, image: null, coins: 1000 }]]);
  const ev = tiktokGift({ giftId: '77', gift: { id: '77', image: { urlList: ['https://evil.example/x.png'] } },
    repeatCount: 1, groupId: '0', orderId: 'o1', user: { id: '2', uniqueId: 'dan' } }, catalog);
  assert.equal(ev.item.name, 'Galaxy');
  assert.equal(ev.item.image, null);
  assert.equal(ev.count, 1);
  assert.equal(ev.id, 'tiktok:o1');
  assert.equal(tiktokGift({ giftId: '0' }), null);
  assert.equal(tiktokViewers({ total: '345' }), 345);
  assert.equal(tiktokViewers({}), null);
});

test('twitch bits, subs and a community gift counted once', () => {
  const bits = twitchAlert('@bits=250;display-name=Fan;user-id=9;id=b1 :fan!fan@fan PRIVMSG #x :Cheer250');
  assert.equal(bits.kind, 'bits');
  assert.equal(bits.count, 250);
  assert.equal(cheerImage(250), 'https://d3aqoihi2n8ty8.cloudfront.net/actions/cheer/dark/animated/100/4.gif');
  assert.equal(twitchAlert('@bits=0 :a!a@a PRIVMSG #x :hi'), null);
  const sub = twitchAlert('@msg-id=resub;display-name=Ion;user-id=3;msg-param-sub-plan=1000;msg-param-cumulative-months=12;id=s1 :tmi.twitch.tv USERNOTICE #x :yay');
  assert.equal(sub.kind, 'sub');
  assert.equal(sub.detail, 'Tier 1 · 12 luni');
  const st = { mystery: new Set() };
  const mass = twitchAlert('@msg-id=submysterygift;display-name=Big;user-id=4;msg-param-mass-gift-count=5;msg-param-community-gift-id=C1;msg-param-sub-plan=1000;id=m1 :tmi.twitch.tv USERNOTICE #x', st);
  assert.equal(mass.count, 5);
  assert.equal(twitchAlert('@msg-id=subgift;display-name=Big;user-id=4;msg-param-community-gift-id=C1;msg-param-recipient-display-name=Lucky;id=g1 :tmi.twitch.tv USERNOTICE #x', st), null);
  const single = twitchAlert('@msg-id=subgift;display-name=Big;user-id=4;msg-param-recipient-display-name=Lucky;msg-param-sub-plan=1000;id=g2 :tmi.twitch.tv USERNOTICE #x', st);
  assert.equal(single.count, 1);
  assert.equal(single.mergeKey, mass.mergeKey);
  assert.equal(single.detail, 'Tier 1 · pentru Lucky');
});

test('kick gifted subs, recipients not shown again, Kicks gifts', () => {
  const st = { recentGifted: new Map() };
  const g = kickAlert({ event: 'App\\Events\\GiftedSubscriptionsEvent',
    data: JSON.stringify({ gifted_usernames: ['a', 'b', 'c'], gifter_username: 'Boss' }) }, st, 1000);
  assert.equal(g.count, 3);
  assert.equal(g.user, 'Boss');
  assert.equal(kickAlert({ event: 'App\\Events\\SubscriptionEvent', data: '{"username":"B","months":1}' }, st, 2000), null);
  const sub = kickAlert({ event: 'App\\Events\\SubscriptionEvent', data: '{"username":"Zed","months":3}' }, st, 3000);
  assert.equal(sub.detail, '3 luni');
  const k = kickAlert({ event: 'KicksGifted', data: { sender: { username: 'Rich' }, gift: { gift_id: 'hell_yeah', name: 'Hell Yeah', amount: 100 } } });
  assert.equal(k.kind, 'kicks');
  assert.equal(k.item.name, 'Hell Yeah');
  assert.equal(k.detail, '100 Kicks');
  assert.equal(kickAlert({ event: 'App\\Events\\ChatMessageEvent', data: '{}' }), null);
});

test('queue merges consecutive gifts and streaks, one alert at a time', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const q = new AlertQueue({ durationMs: 5000, gapMs: 500 });
  const log = [];
  q.on('show', v => log.push(['show', v.user, v.count]));
  q.on('update', v => log.push(['update', v.count]));
  q.on('hide', id => log.push(['hide', id]));
  const base = { platform: 'tiktok', user: 'Ana', kind: 'gift', mergeKey: 'k1', item: { name: 'Rose' } };
  for (let i = 1; i <= 3; i++) q.push({ ...base, streak: { id: 's1', count: i }, count: 0 });
  q.push({ ...base, streak: { id: 's1', count: 2 }, count: 0 }); // late duplicate: no change
  q.push({ ...base, streak: { id: 's2', count: 7 }, count: 0 }); // next streak, same person+gift: 3+7
  q.push({ platform: 'twitch', user: 'Fan', kind: 'bits', mergeKey: 'k2', item: { name: 'bits' }, count: 100, id: 'x' });
  q.push({ platform: 'twitch', user: 'Fan', kind: 'bits', mergeKey: 'k2', item: { name: 'bits' }, count: 100, id: 'x' }); // dup id
  assert.deepEqual(log, [['show', 'Ana', 1], ['update', 2], ['update', 3], ['update', 10]]);
  t.mock.timers.tick(4000);
  q.push({ ...base, count: 5 }); // still on screen: merge and keep it up
  t.mock.timers.tick(4999);
  assert.equal(log.at(-1)[0], 'update');
  t.mock.timers.tick(1);
  assert.deepEqual(log.at(-1), ['hide', 1]);
  t.mock.timers.tick(500);
  assert.deepEqual(log.at(-1), ['show', 'Fan', 100]);
  const bitsView = q.view(q.current);
  assert.match(bitsView.item.image, /animated\/100\//);
});
