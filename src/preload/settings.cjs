// Settings window: a fixed list of actions, nothing else from Node/Electron is exposed.
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('pink', {
  getState: () => invoke('state:get'),
  setSettings: partial => invoke('settings:set', partial),
  connectOAuth: platform => invoke('account:oauth', platform),
  cancelOAuth: () => invoke('account:oauth-cancel'),
  claim: (platform, handle) => invoke('account:claim', { platform, handle }),
  verify: claimId => invoke('account:verify', claimId),
  removeAccount: id => invoke('account:remove', id),
  refresh: () => invoke('status:refresh'),
  test: () => invoke('overlay:test'),
  testAlert: () => invoke('alert:test'),
  resetLayers: () => invoke('layers:reset'),
  edit: on => invoke('overlay:edit', on),
  open: url => invoke('app:open', url),
  onState(fn) { ipcRenderer.on('state', (_e, s) => fn(s)); },
  onNotice(fn) { ipcRenderer.on('notice', (_e, n) => fn(n)); },
});
