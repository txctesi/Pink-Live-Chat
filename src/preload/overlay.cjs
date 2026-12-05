// Overlay window: receive-only, plus "done moving".
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ['overlay:message', 'overlay:settings', 'overlay:icons', 'overlay:history', 'overlay:edit'];

contextBridge.exposeInMainWorld('overlayApi', {
  on(channel, fn) {
    if (!CHANNELS.includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
  editDone() { ipcRenderer.send('overlay:edit-done'); },
});
