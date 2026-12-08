// Pink Chat Overlay — main process.
// Shows your own live chat (Twitch, YouTube, Kick, TikTok) on top of games / full-screen apps while you are live.
import { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, net, safeStorage, screen, shell } from 'electron';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AlertQueue } from './alerts.mjs';
import { ChatManager } from './chat/manager.mjs';
import { message } from './chat/parse.mjs';
import { loadIcons } from './icons.mjs';
import { ImageCache } from './images.mjs';
import { ServerApi } from './server-api.mjs';
import { SettingsStore, TokenStore } from './settings-store.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version;
const SOURCE_URL = (PKG.repository?.url || '').replace(/^git\+/, '').replace(/\.git$/, '') || null;
const RENDERER = pathToFileURL(join(ROOT, 'src', 'renderer')).href;
const PLATFORMS = ['twitch', 'youtube', 'kick', 'tiktok'];
const LABEL = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok' };
const OPEN_HOSTS = new Set(['pinkie.ro', 'www.pinkie.ro', 'github.com', 'www.youtube.com', 'youtube.com',
  'studio.youtube.com', 'www.tiktok.com', 'tiktok.com', 'www.twitch.tv', 'twitch.tv', 'kick.com']);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
app.setAppUserModelId('ro.pinkie.chatoverlay');

let settings, tokens, api, manager, tray, overlay = null, settingsWin = null;
let barWin = null, alertWin = null, alerts, images;
let alertHideTimer = null;
let accounts = [];                      // last /status answer
let server = { ok: null, error: null, at: 0 };
let editMode = false;
let previewUntil = 0;
let pollTimer = null;
let pollSeconds = 30;
let polling = null;
let pendingOAuth = null;                // { platform, until, before: Map(id -> verified_at) }
let hotkeyErrors = [];
let icons = {};
const recent = [];                      // last messages, replayed if the overlay reloads

// ---------------------------------------------------------------- overlay window
// A saved position is used only while it is still (mostly) on a connected screen.
function onScreen(pos, width) {
  return Boolean(pos) && screen.getAllDisplays().some(({ workArea: a }) =>
    pos.x < a.x + a.width - 60 && pos.x + width > a.x + 60 && pos.y > a.y - 40 && pos.y < a.y + a.height - 40);
}

function overlayBounds() {
  const s = settings.get();
  let pos = s.bounds;
  if (!onScreen(pos, s.width)) {
    const a = screen.getPrimaryDisplay().workArea;
    pos = { x: a.x + a.width - s.width - 24, y: a.y + 96 };
  }
  return { x: pos.x, y: pos.y, width: s.width, height: s.height };
}

function sendOverlay(channel, payload) {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send(channel, payload);
}

// A transparent, click-through, always-on-top window (chat, viewer bar, alerts).
function createLayer(bounds, preload, page, title) {
  const win = new BrowserWindow({
    ...bounds,
    show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true, title,
    webPreferences: {
      preload: join(ROOT, 'src', 'preload', preload),
      contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setContentProtection(settings.get().hideFromCapture);
  win.loadFile(join(ROOT, 'src', 'renderer', page));
  return win;
}

function showLayer(win) {
  if (win && !win.isDestroyed() && !win.isVisible()) {
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
  }
}

function hideLayer(win) {
  if (win && !win.isDestroyed() && win.isVisible()) win.hide();
}

function send(win, channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// ---------------------------------------------------------------- viewer bar (top right)
function barBounds() {
  const s = settings.get();
  const a = screen.getPrimaryDisplay().workArea;
  const width = Math.round(720 * s.barScale);
  const height = Math.round(64 * s.barScale);
  if (onScreen(s.barBounds, width)) return { ...s.barBounds, width, height };
  return { x: a.x + a.width - width - 12, y: a.y + 10, width, height };
}

function barItems() {
  const preview = Date.now() < previewUntil;
  if (preview && !accounts.some(a => a.live === true)) {
    return [{ platform: 'tiktok', viewers: 128 }, { platform: 'youtube', viewers: 42 }, { platform: 'twitch', viewers: 17 },
      { platform: 'kick', viewers: 5 }];
  }
  return accounts.filter(a => a.live === true).map(a => {
    const own = manager.liveViewers.get(`${a.platform}:${a.handle}`);
    return { platform: a.platform, handle: a.handle, viewers: Number.isSafeInteger(own) ? own : a.viewers ?? null };
  });
}

let barQueued = false;
function updateBar() {
  if (barQueued) return;
  barQueued = true;
  setTimeout(() => {
    barQueued = false;
    if (!barWin) return;
    const s = settings.get();
    const items = barItems();
    send(barWin, 'bar:data', { items, icons, scale: s.barScale });
    if (s.viewerBar && (editMode || (s.enabled && items.length))) showLayer(barWin); else hideLayer(barWin);
  }, 150);
}

// ---------------------------------------------------------------- alerts (centre of the screen)
function alertBounds() {
  const s = settings.get();
  const a = screen.getPrimaryDisplay().workArea;
  const width = Math.round(660 * s.alertScale);
  const height = Math.round(260 * s.alertScale);
  if (onScreen(s.alertBounds, width)) return { ...s.alertBounds, width, height };
  return { x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2), width, height };
}

function alertView(v) {
  const url = v.item?.image || null;
  const data = images.peek(url);
  if (url && !data) {
    images.get(url).then(img => { if (img && alerts.current?.id === v.id) send(alertWin, 'alert:update', alertView(alerts.view(alerts.current))); });
  }
  return { ...v, item: { ...v.item, image: data || null }, icons, scale: settings.get().alertScale,
    bgOpacity: settings.get().alertBgOpacity,
    label: LABEL[v.platform] || v.platform };
}

function setupAlerts() {
  alerts = new AlertQueue({ durationMs: settings.get().alertDuration * 1000 });
  alerts.on('show', v => {
    clearTimeout(alertHideTimer);
    showLayer(alertWin);
    send(alertWin, 'alert:show', alertView(v));
  });
  alerts.on('update', v => send(alertWin, 'alert:update', alertView(v)));
  alerts.on('hide', id => {
    send(alertWin, 'alert:hide', id);
    clearTimeout(alertHideTimer);
    alertHideTimer = setTimeout(() => { if (!alerts.current && !editMode) hideLayer(alertWin); }, 900);
  });
  manager.on('alert', ev => {
    const s = settings.get();
    const on = { tiktok: s.alertTikTok, twitch: s.alertTwitch, kick: s.alertKick }[ev.platform];
    if (!s.alertsEnabled || !s.enabled || !on) return;
    if (ev.item?.image) images.get(ev.item.image); // start downloading while it waits in the queue
    alerts.push(ev);
  });
}

function testAlerts() {
  const roses = { platform: 'tiktok', user: 'Pink Family', kind: 'gift', mergeKey: 'test:tiktok:rose',
    item: { name: 'Rose', image: null, icon: 'gift' } };
  for (let i = 1; i <= 10; i++) {
    setTimeout(() => alerts.push({ ...roses, id: null, streak: { id: 'test', count: i }, count: 0 }), i * 250);
  }
  setTimeout(() => alerts.push({ platform: 'twitch', id: null, mergeKey: 'test:twitch:bits', user: 'PinkFan',
    kind: 'bits', item: { name: 'bits', image: null, icon: 'bits' }, count: 500 }), 400);
  setTimeout(() => alerts.push({ platform: 'kick', id: null, mergeKey: 'test:kick:subgift', user: 'kick_user',
    kind: 'subgift', item: { name: 'Abonamente cadou', image: null, icon: 'star' }, count: 5 }), 500);
}

function createOverlay() {
  overlay = createLayer(overlayBounds(), 'overlay.cjs', 'overlay.html', 'Pink Chat Overlay');
  overlay.webContents.on('did-finish-load', () => {
    sendOverlay('overlay:settings', settings.get());
    sendOverlay('overlay:icons', icons);
    sendOverlay('overlay:history', recent);
    sendOverlay('overlay:edit', editMode);
  });
  overlay.on('closed', () => { overlay = null; });
}

function updateOverlay() {
  if (!overlay) return;
  const s = settings.get();
  const show = editMode || Date.now() < previewUntil || (s.enabled && manager.liveCount > 0);
  if (show && !overlay.isVisible()) {
    overlay.showInactive();
    overlay.setAlwaysOnTop(true, 'screen-saver');
  } else if (!show && overlay.isVisible()) {
    overlay.hide();
  }
  updateTray();
  updateBar();
}

function layerStyle() {
  const s = settings.get();
  return { scale: s.alertScale, bgOpacity: s.alertBgOpacity, barScale: s.barScale, icons };
}

// Move mode: the chat, the alert window and the viewer bar (when enabled) can all be dragged at once.
function setEdit(on) {
  if (!overlay || editMode === on) return;
  editMode = on;
  const s = settings.get();
  const layers = [overlay, s.alertsEnabled ? alertWin : null, s.viewerBar ? barWin : null].filter(Boolean);
  if (on) {
    clearTimeout(alertHideTimer);
    for (const w of layers) {
      w.setIgnoreMouseEvents(false);
      w.setFocusable(true);
      w.showInactive();
    }
    overlay.focus();
  } else {
    const pos = w => { const b = w.getBounds(); return { x: b.x, y: b.y }; };
    settings.update({
      bounds: pos(overlay),
      ...(s.alertsEnabled && alertWin ? { alertBounds: pos(alertWin) } : {}),
      ...(s.viewerBar && barWin ? { barBounds: pos(barWin) } : {}),
    });
    for (const w of [overlay, alertWin, barWin]) {
      if (!w || w.isDestroyed()) continue;
      w.setIgnoreMouseEvents(true);
      w.setFocusable(false);
    }
    if (!alerts.current) hideLayer(alertWin);
  }
  sendOverlay('overlay:edit', on);
  send(alertWin, 'layer:edit', { on: on && s.alertsEnabled, ...layerStyle() });
  send(barWin, 'layer:edit', { on: on && s.viewerBar, ...layerStyle() });
  updateOverlay();
  broadcastState();
}

function resetPositions() {
  settings.update({ bounds: null, alertBounds: null, barBounds: null });
  overlay?.setBounds(overlayBounds());
  alertWin?.setBounds(alertBounds());
  barWin?.setBounds(barBounds());
}

function setEnabled(on) {
  settings.update({ enabled: on });
  sendOverlay('overlay:settings', settings.get());
  updateOverlay();
  broadcastState();
}

function testMessages() {
  previewUntil = Date.now() + 20000;
  const samples = [
    message('twitch', 'PinkFan', 'Salut din chatul Twitch! 💜', { color: '#9146FF' }),
    message('youtube', 'Ascultător Pink Radio', 'Ce melodie e asta? 🎶'),
    message('kick', 'kick_user', 'Merge și Kick 👍', { color: '#53FC18' }),
    message('tiktok', 'Pink Family', 'Mesaj de test din TikTok ✨'),
    message('youtube', 'Super Fan', 'Super Chat de test', { kind: 'super', amount: '5,00 RON' }),
  ];
  samples.forEach((m, i) => setTimeout(() => sendOverlay('overlay:message', m), i * 700));
  updateOverlay();
}

// ---------------------------------------------------------------- tray
function updateTray() {
  if (!tray) return;
  const live = accounts.filter(a => a.live === true).map(a => LABEL[a.platform]);
  tray.setToolTip(live.length ? `Pink Chat Overlay — LIVE pe ${[...new Set(live)].join(', ')}` : 'Pink Chat Overlay — offline');
  const s = settings.get();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Setări și conturi', click: openSettings },
    { label: `Overlay activ (${s.hotkeyToggle.replace('Control', 'Ctrl')})`, type: 'checkbox', checked: s.enabled,
      click: item => setEnabled(item.checked) },
    { label: editMode ? 'Gata cu mutarea' : `Mută ferestrele (${s.hotkeyEdit.replace('Control', 'Ctrl')})`,
      click: () => setEdit(!editMode) },
    { label: 'Mesaje de test', click: testMessages },
    { type: 'separator' },
    { label: 'Ieșire', click: () => app.quit() },
  ]));
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(join(ROOT, 'assets', 'tray.png')));
  tray.on('click', openSettings);
  updateTray();
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyErrors = [];
  const s = settings.get();
  const reg = (accel, fn) => {
    try { if (!globalShortcut.register(accel, fn)) hotkeyErrors.push(accel); } catch { hotkeyErrors.push(accel); }
  };
  reg(s.hotkeyToggle, () => setEnabled(!settings.get().enabled));
  reg(s.hotkeyEdit, () => setEdit(!editMode));
}

// ---------------------------------------------------------------- settings window
function openSettings() {
  if (settingsWin) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 780, height: 760, minWidth: 640, minHeight: 560, title: 'Pink Chat Overlay',
    backgroundColor: '#14101a', autoHideMenuBar: true, icon: join(ROOT, 'assets', 'icon.png'),
    webPreferences: {
      preload: join(ROOT, 'src', 'preload', 'settings.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  settingsWin.removeMenu();
  settingsWin.loadFile(join(ROOT, 'src', 'renderer', 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}

function snapshot() {
  const chats = manager.states();
  return {
    version: VERSION, sourceUrl: SOURCE_URL, settings: settings.get(), server, editMode, hotkeyErrors, icons,
    pendingOAuth: pendingOAuth?.platform || null, packaged: app.isPackaged,
    accounts: accounts.map(a => ({
      id: a.id, platform: a.platform, handle: a.handle, display_name: a.display_name,
      live: a.live, error: a.error, title: a.title || null, url: a.url || null,
      viewers: manager.liveViewers.get(`${a.platform}:${a.handle}`) ?? a.viewers ?? null,
      chat: chats[`${a.platform}:${a.handle}`] || null,
    })),
  };
}

let stateQueued = false;
function broadcastState() {
  if (!settingsWin || stateQueued) return;
  stateQueued = true;
  setTimeout(() => {
    stateQueued = false;
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('state', snapshot());
  }, 100);
}

// ---------------------------------------------------------------- server polling
async function poll() {
  if (polling) return polling;
  clearTimeout(pollTimer);
  polling = (async () => {
    try {
      const r = await api.status();
      accounts = Array.isArray(r.accounts) ? r.accounts.filter(a => PLATFORMS.includes(a.platform)) : [];
      pollSeconds = Math.min(120, Math.max(15, Number(r.poll_seconds) || 30));
      server = { ok: true, error: null, at: Date.now() };
      manager.sync(accounts);
    } catch (e) {
      // Keep running chats: a server hiccup must not cut a live chat.
      server = { ok: false, error: e.message, at: Date.now() };
    }
    updateOverlay();
    broadcastState();
    pollTimer = setTimeout(poll, pollSeconds * 1000);
  })();
  try { await polling; } finally { polling = null; }
}

async function watchOAuth() {
  while (pendingOAuth && Date.now() < pendingOAuth.until) {
    await new Promise(done => setTimeout(done, 3000));
    if (!pendingOAuth) return;
    try {
      const r = await api.accounts();
      const changed = (r.accounts || []).some(a => a.platform === pendingOAuth.platform
        && pendingOAuth.before.get(a.id) !== a.verified_at);
      if (changed) {
        pendingOAuth = null;
        await poll();
        settingsWin?.webContents.send('notice', { ok: true, text: 'Cont conectat și verificat.' });
        return;
      }
    } catch { /* retry */ }
  }
  pendingOAuth = null;
  broadcastState();
}

// ---------------------------------------------------------------- IPC (settings window only)
function trusted(event) {
  // Only the settings window, and only our own page inside it.
  if (!settingsWin || event.sender !== settingsWin.webContents) return false;
  const url = decodeURIComponent(event.senderFrame?.url || '').toLowerCase();
  return url.startsWith(decodeURIComponent(RENDERER).toLowerCase() + '/');
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!trusted(event)) return { ok: false, error: 'forbidden' };
    try {
      return { ok: true, ...((await fn(event, ...args)) || {}) };
    } catch (e) {
      return { ok: false, error: e?.message || String(e), code: e?.code || null };
    }
  });
}

function registerIpc() {
  handle('state:get', () => snapshot());

  handle('settings:set', (_e, partial) => {
    const prev = settings.get();
    const s = settings.update(partial || {});
    for (const w of [barWin, alertWin]) if (w && !w.isDestroyed()) w.setContentProtection(s.hideFromCapture);
    if (prev.barScale !== s.barScale) barWin?.setBounds(barBounds());
    if (prev.alertScale !== s.alertScale) alertWin?.setBounds(alertBounds());
    if (prev.alertScale !== s.alertScale || prev.alertBgOpacity !== s.alertBgOpacity || prev.barScale !== s.barScale) {
      send(alertWin, 'layer:style', layerStyle());
      send(barWin, 'layer:style', layerStyle());
    }
    alerts.setDuration(s.alertDuration * 1000);
    if (!s.alertsEnabled) alerts.clear();
    updateBar();
    if (overlay) {
      overlay.setContentProtection(s.hideFromCapture);
      if (prev.width !== s.width || prev.height !== s.height || JSON.stringify(prev.bounds) !== JSON.stringify(s.bounds)) {
        overlay.setBounds(overlayBounds());
      }
    }
    if (prev.hotkeyToggle !== s.hotkeyToggle || prev.hotkeyEdit !== s.hotkeyEdit) registerHotkeys();
    if (prev.autostart !== s.autostart && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: s.autostart, args: ['--hidden'] });
    }
    manager.opts.pusherKey = s.kickPusherKey;
    manager.opts.pusherCluster = s.kickPusherCluster;
    sendOverlay('overlay:settings', s);
    updateOverlay();
    broadcastState();
    return { settings: s, restartNeeded: prev.serverUrl !== s.serverUrl };
  });

  handle('account:oauth', async (_e, platform) => {
    if (!['twitch', 'kick'].includes(platform)) throw new Error('Platformă invalidă');
    const before = new Map();
    try { for (const a of (await api.accounts()).accounts || []) before.set(a.id, a.verified_at); } catch { /* ignore */ }
    const { url } = await api.oauthLink(platform);
    if (typeof url !== 'string' || !url.startsWith(settings.get().serverUrl + '/overlay/link/')) throw new Error('Link invalid de la server');
    await shell.openExternal(url);
    pendingOAuth = { platform, until: Date.now() + 15 * 60 * 1000, before };
    watchOAuth();
    broadcastState();
  });

  handle('account:oauth-cancel', () => { pendingOAuth = null; broadcastState(); });

  handle('account:claim', async (_e, { platform, handle: h } = {}) => {
    if (!['youtube', 'tiktok'].includes(platform)) throw new Error('Platformă invalidă');
    return { claim: await api.claim(platform, String(h || '').slice(0, 120)) };
  });

  handle('account:verify', async (_e, claimId) => {
    const r = await api.verifyClaim(String(claimId || ''));
    await poll();
    return { message: r.message, account: r.account };
  });

  handle('account:remove', async (_e, id) => {
    await api.removeAccount(Number(id));
    await poll();
  });

  handle('status:refresh', async () => { await poll(); });
  handle('overlay:test', () => { testMessages(); });
  handle('alert:test', () => { testAlerts(); });
  handle('layers:reset', () => { if (editMode) setEdit(false); resetPositions(); });
  handle('overlay:edit', (_e, on) => { setEdit(on === undefined ? !editMode : !!on); });

  handle('app:open', (_e, url) => {
    let u;
    try { u = new URL(String(url)); } catch { throw new Error('URL invalid'); }
    if (u.protocol !== 'https:' || !OPEN_HOSTS.has(u.hostname)) throw new Error('URL nepermis');
    shell.openExternal(u.href);
  });

  // The overlay may only ask to leave edit mode (its "Gata" button / Esc).
  ipcMain.on('overlay:edit-done', event => {
    if ([overlay, alertWin, barWin].some(w => w && !w.isDestroyed() && event.sender === w.webContents)) setEdit(false);
  });
}

// ---------------------------------------------------------------- app lifecycle
app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', e => e.preventDefault());
  wc.on('will-attach-webview', e => e.preventDefault());
});

app.on('second-instance', () => openSettings());
app.on('window-all-closed', () => { /* stay in the tray */ });
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  manager?.stopAll();
});

app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  settings = new SettingsStore(dir);
  tokens = new TokenStore(dir, safeStorage);
  const s = settings.get();
  api = new ServerApi({
    baseUrl: s.serverUrl, version: VERSION,
    loadToken: () => tokens.load(), saveToken: t => tokens.save(t),
  });
  manager = new ChatManager({ fetch: (u, o) => net.fetch(u, o), pusherKey: s.kickPusherKey, pusherCluster: s.kickPusherCluster });
  api.onReset = () => { accounts = []; manager.stopAll(); };
  images = new ImageCache((u, o) => net.fetch(u, o));
  manager.on('viewers', () => updateBar());
  manager.on('message', m => {
    recent.push(m);
    if (recent.length > 50) recent.shift();
    sendOverlay('overlay:message', m);
  });
  manager.on('state', () => broadcastState());
  manager.on('changed', () => { updateOverlay(); updateBar(); });

  registerIpc();
  createTray();
  createOverlay();
  barWin = createLayer(barBounds(), 'layers.cjs', 'bar.html', 'Pink Chat Overlay — vieweri');
  alertWin = createLayer(alertBounds(), 'layers.cjs', 'alert.html', 'Pink Chat Overlay — alerte');
  barWin.webContents.on('did-finish-load', updateBar);
  setupAlerts();
  registerHotkeys();
  const relayout = () => {
    overlay?.setBounds(overlayBounds());
    barWin?.setBounds(barBounds());
    alertWin?.setBounds(alertBounds());
  };
  screen.on('display-removed', relayout);
  screen.on('display-metrics-changed', relayout);

  // Keep the overlay above full-screen (borderless) games that grab the top of the z-order.
  setInterval(() => {
    if (previewUntil && Date.now() > previewUntil) { previewUntil = 0; updateOverlay(); updateBar(); }
    for (const w of [overlay, barWin, alertWin]) {
      if (w && !w.isDestroyed() && w.isVisible() && !(w === overlay && editMode)) { w.setAlwaysOnTop(true, 'screen-saver'); w.moveTop(); }
    }
  }, 3000);

  loadIcons(join(dir, 'icons'), (u, o) => net.fetch(u, o)).then(i => {
    icons = i;
    sendOverlay('overlay:icons', icons);
    updateBar();
    broadcastState();
  }).catch(() => {});

  const hidden = process.argv.includes('--hidden');
  await poll();
  if (!hidden || accounts.length === 0) openSettings();
});
