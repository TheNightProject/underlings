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
  // The app's browser, which only its own window's page drives: the Claude Code window's one goes by no key, the dashboard's tabs by theirs.
  const rect = (r) => (r ? { x: Number(r.x), y: Number(r.y), width: Number(r.width), height: Number(r.height) } : null);
  const tab = (key) => (key == null ? undefined : String(key));
  contextBridge.exposeInMainWorld('ccBrowser', {
    open: (key) => ipcRenderer.send('browser:open', tab(key)),
    close: (key) => ipcRenderer.send('browser:close', tab(key)),
    place: (r, key) => ipcRenderer.send('browser:place', rect(r), tab(key)),
    go: (text, key) => ipcRenderer.send('browser:go', String(text), tab(key)),
    run: (verb, key) => ipcRenderer.send('browser:run', String(verb), tab(key)),
    width: (px) => ipcRenderer.send('browser:width', Number(px)),
    onState: (listener) => {
      ipcRenderer.on('browser:state', (_event, state) => listener(state));
      ipcRenderer.send('browser:ready');
    },
  });
}
