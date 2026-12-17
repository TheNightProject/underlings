import { chromeUserAgent } from './viewer.mjs';

// A browser for what you are working on, a dev server, a preview or an MR: on the dashboard, or pinned to the right of Claude Code in its window.
export const PANE = { width: 560, min: 320, max: 2400 };
export const SEARCH = 'https://www.google.com/search?q=';
const POPUP = { width: 520, height: 700 };
const PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|[^/:?#\s]+\.(localhost|test))(:\d+)?([/?#]|$)/i;
const ABORTED = -3;
const SAYS = {
  ERR_CONNECTION_REFUSED: (host) => `Nothing answered at ${host}. Is it running?`,
  ERR_NAME_NOT_RESOLVED: (host) => `There is no site at ${host}.`,
  ERR_INTERNET_DISCONNECTED: () => 'You are offline.',
};
const VERBS = {
  back: (p) => p.view?.webContents.navigationHistory.goBack(),
  forward: (p) => p.view?.webContents.navigationHistory.goForward(),
  stop: (p) => p.view?.webContents.stop(),
};

function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export const webAllows = (url) => ['http:', 'https:'].includes(parse(url)?.protocol) || url === 'about:blank';
export const partitionFor = (id) => `persist:browser-${id}`;

// What you type in its address bar: a link as it is, a host with its scheme added (plain http for a local one), anything else searched for.
export function addressOf(text) {
  const typed = String(text ?? '').trim();
  if (!typed) return null;
  if (/^https?:\/\//i.test(typed)) return parse(typed)?.href ?? null;
  if (LOCAL.test(typed)) return parse('http://' + typed)?.href ?? null;
  if (/^[a-z][a-z\d+.-]*:\D/i.test(typed)) return null;
  if (/\s/.test(typed) || !/\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(typed)) return SEARCH + encodeURIComponent(typed);
  return parse('https://' + typed)?.href ?? null;
}

// Widened to the right for the pane, as far as the screen allows, moving left once it reaches the edge.
export function widened(bounds, area, by) {
  const width = Math.min(bounds.width + by, area.width);
  const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width));
  return { ...bounds, x, width };
}

export function failure(url, code, description) {
  const host = parse(url)?.host || url;
  return SAYS[description]?.(host) ?? `${host} did not load (${description || code}).`;
}

export function createBrowser({ electron, safePage, chromeVersion, openExternal, saved, windowOf, areaOf, log = () => {} }) {
  const { WebContentsView, session, ipcMain } = electron;
  const panes = new Map();
  const sessions = new Set();

  const on = (channel, fn) => ipcMain.on(channel, (event, ...args) => {
    const pane = paneOf(event);
    if (pane) fn(pane, ...args);
  });
  on('browser:ready', ready);
  on('browser:open', (p) => open(p));
  on('browser:close', close);
  on('browser:place', place);
  on('browser:go', (p, text) => go(p, text));
  on('browser:width', keepWidth);
  on('browser:run', (p, verb) => {
    if (verb === 'reload') return reload(p);
    if (verb === 'outside') return p.url && sendOut(p.url);
    if (Object.hasOwn(VERBS, verb)) VERBS[verb](p);
  });

  // Each window has a pane of its own, kept as its workspace left it: the dashboard's floats over it, the Claude Code window's sits beside it.
  function paneOf(event) {
    const at = windowOf(event);
    if (!at) return null;
    if (!panes.has(at.win)) {
      const was = saved(at.id, at.kind).read();
      const width = Number.isFinite(was.width) ? clampWidth(was.width) : PANE.width;
      panes.set(at.win, { id: at.id, kind: at.kind, win: at.win, view: null, open: was.open === true, width, url: webAllows(was.url) ? was.url : null, title: '', loading: false, error: null, rect: null, widenedTo: null });
      at.win.on('closed', () => drop(at.win));
    }
    return panes.get(at.win);
  }

  // A window opening again, pinned, shows the page it was left on.
  function ready(p) {
    if (p.open && p.url && !p.view) return load(p, p.url);
    tell(p);
  }

  const clampWidth = (width) => Math.round(Math.min(PANE.max, Math.max(PANE.min, width)));

  function keep(p) {
    saved(p.id, p.kind).write({ open: p.open, width: p.width, url: p.url });
  }

  function open(p) {
    if (p.open) return tell(p);
    p.open = true;
    widen(p);
    keep(p);
    if (p.url && !p.view) load(p, p.url);
    tell(p);
  }

  function close(p) {
    if (!p.open) return tell(p);
    p.open = false;
    p.rect = null;
    narrow(p);
    keep(p);
    layout(p);
    tell(p);
  }

  // Only the Claude Code window grows for it; the dashboard's floats inside its own window.
  function widen(p) {
    if (p.kind !== 'window' || p.win.isMaximized?.() || p.win.isFullScreen?.()) return;
    const from = p.win.getBounds();
    const to = widened(from, areaOf(from), p.width);
    if (to.x === from.x && to.width === from.width) return;
    p.win.setBounds(to);
    p.widenedTo = { from, to };
  }

  // Narrowed back only if it is as the pane left it, so a window you have since moved or sized stays as you made it.
  function narrow(p) {
    const was = p.widenedTo;
    p.widenedTo = null;
    if (!was) return;
    const now = p.win.getBounds();
    if (now.x !== was.to.x || now.width !== was.to.width) return;
    p.win.setBounds({ ...now, x: was.from.x, width: was.from.width });
  }

  // Where the page drew the pane's body, in its own pixels; none hides the page, as while the divider is dragged.
  function place(p, rect) {
    const zoom = p.win.webContents.getZoomFactor?.() ?? 1;
    const ok = rect && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(rect[k]));
    p.rect = ok ? Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, Math.max(0, Math.round(rect[k] * zoom))])) : null;
    layout(p);
  }

  function keepWidth(p, width) {
    if (!Number.isFinite(width)) return;
    p.width = clampWidth(width);
    keep(p);
    tell(p);
  }

  function go(p, text) {
    const url = addressOf(text);
    if (!url) {
      p.error = { url: null, text: `Only web addresses open here, not ${String(text).trim()}.` };
      layout(p);
      return tell(p);
    }
    if (!p.open) open(p);
    load(p, url);
  }

  function reload(p) {
    if (p.error?.url) return load(p, p.error.url);
    if (p.view) p.view.webContents.reload();
  }

  function load(p, url) {
    viewOf(p);
    p.error = null;
    p.url = url;
    keep(p);
    p.view.webContents.loadURL(url).catch(() => {});
    layout(p);
    tell(p);
  }

  function viewOf(p) {
    if (p.view) return p.view;
    const partition = partitionFor(p.id);
    prepare(partition);
    const view = new WebContentsView({ webPreferences: { ...safePage, partition } });
    const contents = view.webContents;
    guard(p, contents);
    const changed = () => tell(p);
    const loading = (now) => () => {
      p.loading = now;
      changed();
    };
    contents.on('did-start-loading', loading(true));
    contents.on('did-stop-loading', loading(false));
    contents.on('page-title-updated', (event, title) => {
      p.title = title;
      changed();
    });
    contents.on('did-navigate', (event, url) => arrived(p, url));
    contents.on('did-navigate-in-page', (event, url, isMainFrame) => isMainFrame && arrived(p, url));
    contents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === ABORTED) return;
      p.error = { url, text: failure(url, code, description) };
      layout(p);
      changed();
    });
    contents.on('render-process-gone', () => {
      p.error = { url: p.url, text: 'The page stopped working.' };
      layout(p);
      changed();
    });
    p.win.contentView.addChildView(view);
    p.view = view;
    return view;
  }

  function arrived(p, url) {
    p.url = url;
    p.error = null;
    keep(p);
    layout(p);
    tell(p);
  }

  // Its own sign-ins, apart from the dashboard's and claude.ai's, and a plain Chrome to the sites it visits.
  function prepare(partition) {
    if (sessions.has(partition)) return;
    sessions.add(partition);
    const ses = session.fromPartition(partition);
    ses.setUserAgent(chromeUserAgent(chromeVersion));
    ses.setPermissionRequestHandler((contents, permission, allow) => allow(PERMISSIONS.has(permission)));
    ses.on('will-download', (event, item) => {
      event.preventDefault();
      sendOut(item.getURL());
    });
  }

  // A link that opens a tab opens here instead; a popup, such as a sign-in, opens over the window; anything not on the web stays out.
  function guard(p, contents) {
    contents.setWindowOpenHandler(({ url, disposition }) => {
      if (!webAllows(url)) return refuse(url);
      if (disposition === 'new-window') return { action: 'allow', overrideBrowserWindowOptions: { ...POPUP, parent: p.win } };
      load(p, url);
      return { action: 'deny' };
    });
    const keepToWeb = (event) => {
      if (webAllows(event.url)) return;
      event.preventDefault();
      refuse(event.url);
    };
    contents.on('will-navigate', keepToWeb);
    contents.on('will-redirect', keepToWeb);
    contents.on('did-create-window', (popup) => {
      popup.webContents.setWindowOpenHandler(({ url }) => {
        if (!webAllows(url)) return refuse(url);
        load(p, url);
        return { action: 'deny' };
      });
      popup.webContents.on('will-navigate', keepToWeb);
      popup.webContents.on('will-redirect', keepToWeb);
    });
  }

  function refuse(url) {
    log(`kept a ${parse(url)?.protocol ?? 'strange'} link from opening in the browser beside Claude Code`);
    return { action: 'deny' };
  }

  function sendOut(url) {
    const host = parse(url)?.host || 'a link';
    Promise.resolve()
      .then(() => openExternal(url))
      .then(() => log(`sent ${host} from the browser beside Claude Code to your browser`), (err) => log(`kept ${host} in the browser beside Claude Code: ${err.message}`));
  }

  // The page shows through where the view is hidden: before anything has loaded, when it failed, or with the pane shut.
  function layout(p) {
    if (!p.view) return;
    const shown = p.open && Boolean(p.rect) && !p.error && p.rect.width > 0 && p.rect.height > 0;
    if (shown) p.view.setBounds(p.rect);
    p.view.setVisible(shown);
  }

  function tell(p) {
    const contents = p.win.webContents;
    if (contents.isDestroyed()) return;
    const history = p.view?.webContents.navigationHistory;
    contents.send('browser:state', {
      open: p.open,
      width: p.width,
      url: p.url,
      title: p.title,
      loading: p.loading,
      canGoBack: Boolean(history?.canGoBack()),
      canGoForward: Boolean(history?.canGoForward()),
      error: p.error?.text ?? null,
    });
  }

  // A view's page lives on after its window closes unless it is closed too.
  function drop(win) {
    const p = panes.get(win);
    panes.delete(win);
    if (p?.view && !p.view.webContents.isDestroyed()) p.view.webContents.close();
  }

  return { panes };
}
