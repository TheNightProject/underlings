const { contextBridge, ipcRenderer } = require('electron');

const ORIGIN_ARG = '--cc-origin=';
const origin = process.argv.find((arg) => arg.startsWith(ORIGIN_ARG))?.slice(ORIGIN_ARG.length);

// Only the dashboard's own top frame gets the terminal, so a page it frames, or one it was sent to, cannot type into Claude Code.
if (origin && window.top === window && location.origin === origin) {
  contextBridge.exposeInMainWorld('ccTerminal', {
    // No key is the workspace's Claude Code; an agent's handle is that agent's session open in its window.
    write: (data, key) => ipcRenderer.send('terminal:write', String(data), key == null ? null : String(key)),
    resize: (cols, rows, key) => ipcRenderer.send('terminal:resize', Number(cols), Number(rows), key == null ? null : String(key)),
    attach: (cols, rows, key) => ipcRenderer.send('terminal:attach', Number(cols), Number(rows), key == null ? null : String(key)),
    onData: (listener) => ipcRenderer.on('terminal:data', (_event, data, key) => listener(data, key ?? null)),
  });
}
