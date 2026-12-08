import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULTS, sanitize } from '../src/main/settings-store.mjs';

test('settings are clamped and validated', () => {
  const s = sanitize({ fontSize: 500, bgOpacity: -1, hotkeyToggle: 'rm -rf', hotkeyEdit: 'Control+Shift+F9',
    serverUrl: 'http://evil.example', bounds: { x: 10.4, y: 'a' }, maxMessages: 3.6 });
  assert.equal(s.fontSize, 40);
  assert.equal(s.bgOpacity, 0);
  assert.equal(s.hotkeyToggle, DEFAULTS.hotkeyToggle);
  assert.equal(s.hotkeyEdit, 'Control+Shift+F9');
  assert.equal(s.serverUrl, DEFAULTS.serverUrl);
  assert.equal(s.bounds, null);
  assert.equal(s.maxMessages, 4);
  assert.equal(sanitize({ serverUrl: 'https://pinkie.ro/bot/' }).serverUrl, 'https://pinkie.ro/bot');
  const l = sanitize({ alertBounds: { x: 100.6, y: 20 }, barBounds: { x: 'a', y: 1 }, alertBgOpacity: 1.7 });
  assert.deepEqual(l.alertBounds, { x: 101, y: 20 });
  assert.equal(l.barBounds, null);
  assert.equal(l.alertBgOpacity, 1);
});
