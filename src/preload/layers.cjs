// Viewer bar + alert windows: receive-only.
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ['bar:data', 'alert:show', 'alert:update', 'alert:hide', 'layer:edit', 'layer:style'];

contextBridge.exposeInMainWorld('layerApi', {
  on(channel, fn) {
    if (!CHANNELS.includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
  editDone() { ipcRenderer.send('overlay:edit-done'); },
});
