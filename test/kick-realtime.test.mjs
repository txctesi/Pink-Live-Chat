import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kickRealtime, KICK_RETIRED_KEY } from '../src/main/chat/kick.mjs';
import { sanitize } from '../src/main/settings-store.mjs';

const answer = body => async () => ({ ok: true, json: async () => body });

test('Kick realtime: takes the Pusher key and cluster Kick offers', async () => {
  const got = await kickRealtime(answer({ data: { connections: [{ provider: 'pusher', app_key: '34bf7a0ff419a2a775b9', cluster: 'us2' }] } }));
  assert.deepEqual(got, { key: '34bf7a0ff419a2a775b9', cluster: 'us2' });
});

test('Kick realtime: refuses anything that is not a plain key and cluster', async () => {
  await assert.rejects(kickRealtime(answer({ data: { connections: [{ provider: 'pusher', app_key: 'x.evil.com/', cluster: 'us2' }] } })));
  await assert.rejects(kickRealtime(answer({ data: { connections: [{ provider: 'centrifugo', url: 'wss://example' }] } })));
  await assert.rejects(kickRealtime(async () => ({ ok: false, status: 503 })));
});

test('Settings: the retired key saved by older versions goes back to automatic', () => {
  assert.equal(sanitize({ kickPusherKey: KICK_RETIRED_KEY }).kickPusherKey, '');
  assert.equal(sanitize({ kickPusherKey: '0123456789abcdef0123' }).kickPusherKey, '0123456789abcdef0123');
  assert.equal(sanitize({}).kickPusherKey, '');
});
