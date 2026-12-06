// Viewer bar + alert windows: receive-only.
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ['bar:data', 'alert:show', 'alert:update', 'alert:hide'];

contextBridge.exposeInMainWorld('layerApi', {
  on(channel, fn) {
    if (!CHANNELS.includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
});
