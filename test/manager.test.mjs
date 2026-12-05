import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { ChatManager } from '../src/main/chat/manager.mjs';

class Fake extends EventEmitter {
  constructor(acc) { super(); this.acc = acc; this.state = 'stopped'; this.started = 0; this.stoppedCount = 0; }
  start() { this.started++; this.state = 'connected'; }
  stop() { this.stoppedCount++; this.state = 'stopped'; }
}

function mgr() {
  const m = new ChatManager({});
  m.made = [];
  m.create = acc => { const f = new Fake(acc); m.made.push(f); return f; };
  return m;
}

test('starts chats only for live accounts and closes them after the offline grace', () => {
  const m = mgr();
  m.sync([{ platform: 'tiktok', handle: 'a', live: true }, { platform: 'twitch', handle: 'b', live: false }]);
  assert.equal(m.liveCount, 1);
  assert.equal(m.made[0].acc.handle, 'a');
  m.sync([{ platform: 'tiktok', handle: 'a', live: null }]); // server unsure: keep
  assert.equal(m.liveCount, 1);
  m.sync([{ platform: 'tiktok', handle: 'a', live: false }]); // 1st offline: keep
  assert.equal(m.liveCount, 1);
  m.sync([{ platform: 'tiktok', handle: 'a', live: false }]); // 2nd offline: close
  assert.equal(m.liveCount, 0);
  assert.equal(m.made[0].stoppedCount, 1);
});

test('removed account closes at once; new YouTube video restarts the chat', () => {
  const m = mgr();
  m.sync([{ platform: 'youtube', handle: '@x', live: true, stream_id: 'aaaaaaaaaaa' }]);
  m.sync([{ platform: 'youtube', handle: '@x', live: true, stream_id: 'bbbbbbbbbbb' }]);
  assert.equal(m.made.length, 2);
  assert.equal(m.made[0].stoppedCount, 1);
  m.sync([]);
  assert.equal(m.liveCount, 0);
});

test('duplicate messages are dropped', () => {
  const m = mgr();
  const got = [];
  m.on('message', x => got.push(x));
  m.sync([{ platform: 'kick', handle: 'k', live: true }]);
  const msg = { id: 'kick:1', platform: 'kick', author: 'a', text: 't' };
  m.made[0].emit('message', msg);
  m.made[0].emit('message', msg);
  assert.equal(got.length, 1);
});
