import { chromeUserAgent } from './viewer.mjs';

// A browser for what you are working on, a dev server, a preview or an MR: tabs on the dashboard, or one pinned to the right of Claude Code in its window.
export const PANE = { width: 560, min: 320, max: 2400 };
export const SEARCH = 'https://www.google.com/search?q=';
const POPUP = { width: 520, height: 700 };
const PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|[^/:?#\s]+\.(localhost|test))(:\d+)?([/?#]|$)/i;
const ABORTED = -3;
const TABS = 24;
const KEY = /^[\w-]{1,40}$/;
const BESIDE = 'beside';
const keyed = (key) => typeof key === 'string' && KEY.test(key);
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
  const hosts = new Map();
  const sessions = new Set();

  // The Claude Code window's one browser goes by no key; each of the dashboard's tabs goes by the key its page gave it.
  const on = (channel, fn) => ipcMain.on(channel, (event, ...args) => {
    const h = hostOf(event);
    if (h) fn(h, ...args);
  });
  const onPage = (channel, fn) => on(channel, (h, value, key) => {
    const p = pageOf(h, key);
    if (p) fn(h, p, value);
  });
  on('browser:ready', ready);
  on('browser:open', (h, key) => open(h, key));
  on('browser:close', (h, key) => close(h, key));
  on('browser:go', (h, text, key) => go(h, key, text));
  on('browser:width', keepWidth);
  onPage('browser:place', place);
  onPage('browser:run', (h, p, verb) => {
    if (verb === 'reload') return reload(h, p);
    if (verb === 'outside') return p.url && sendOut(p.url);
    if (Object.hasOwn(VERBS, verb)) VERBS[verb](p);
  });

  // Each window has its own, kept as its workspace left it: the Claude Code window's one pinned beside it, the dashboard's tabs.
  function hostOf(event) {
    const at = windowOf(event);
    if (!at) return null;
    if (!hosts.has(at.win)) {
      const was = saved(at.id, at.kind).read();
      const width = Number.isFinite(was.width) ? clampWidth(was.width) : PANE.width;
      const h = { id: at.id, kind: at.kind, win: at.win, open: was.open === true, width, tabs: new Map(), made: 0, widenedTo: null };
      const kept = at.kind === 'window' ? [{ key: BESIDE, url: was.url }] : keptTabs(was);
      for (const t of kept) addPage(h, t.key, { url: webAllows(t.url) ? t.url : null, title: typeof t.title === 'string' ? t.title : '' });
      hosts.set(at.win, h);
      at.win.on('closed', () => drop(at.win));
    }
    return hosts.get(at.win);
  }

  // The dashboard's tabs as they were left, or the one page an older version kept.
  function keptTabs(was) {
    if (Array.isArray(was.tabs)) return was.tabs.filter((t) => keyed(t?.key)).slice(0, TABS);
    return was.url ? [{ key: 'b0', url: was.url }] : [];
  }

  function addPage(h, key, extra = {}) {
    const p = { key, view: null, url: null, title: '', loading: false, error: null, rect: null, opener: null, ...extra };
    h.tabs.set(key, p);
    return p;
  }

  function pageOf(h, key) {
    if (h.kind === 'window') return h.tabs.get(BESIDE);
    return keyed(key) ? h.tabs.get(key) ?? null : null;
  }

  // A window opening again, pinned, shows the page it was left on; a dashboard tab loads once it is first in view.
  function ready(h) {
    const p = h.tabs.get(BESIDE);
    if (h.kind === 'window' && h.open && p?.url && !p.view) return load(h, p, p.url);
    tell(h);
  }

  const clampWidth = (width) => Math.round(Math.min(PANE.max, Math.max(PANE.min, width)));

  function keep(h) {
    const store = saved(h.id, h.kind);
    if (h.kind === 'window') return store.write({ open: h.open, width: h.width, url: h.tabs.get(BESIDE)?.url ?? null });
    store.write({ tabs: [...h.tabs.values()].map(({ key, url, title }) => ({ key, url, title })) });
  }

  // The Claude Code window's is pinned open; on the dashboard, a new tab.
  function open(h, key) {
    if (h.kind !== 'window') {
      if (keyed(key) && !h.tabs.has(key) && h.tabs.size < TABS) {
        addPage(h, key);
        keep(h);
      }
      return tell(h);
    }
    if (h.open) return tell(h);
    h.open = true;
    widen(h);
    keep(h);
    const p = h.tabs.get(BESIDE);
    if (p.url && !p.view) load(h, p, p.url);
    tell(h);
  }

  // Unpinned, the Claude Code window's keeps its page for next time; a dashboard tab closed is gone.
  function close(h, key) {
    if (h.kind !== 'window') {
      const p = pageOf(h, key);
      if (p) {
        h.tabs.delete(p.key);
        shut(h, p);
        keep(h);
      }
      return tell(h);
    }
    if (!h.open) return tell(h);
    h.open = false;
    const p = h.tabs.get(BESIDE);
    p.rect = null;
    narrow(h);
    keep(h);
    layout(h, p);
    tell(h);
  }

  function shut(h, p) {
    if (!p.view) return;
    h.win.contentView.removeChildView?.(p.view);
    if (!p.view.webContents.isDestroyed()) p.view.webContents.close();
    p.view = null;
  }

  // Only the Claude Code window grows for it; the dashboard's are inside its own window.
  function widen(h) {
    if (h.kind !== 'window' || h.win.isMaximized?.() || h.win.isFullScreen?.()) return;
    const from = h.win.getBounds();
    const to = widened(from, areaOf(from), h.width);
    if (to.x === from.x && to.width === from.width) return;
    h.win.setBounds(to);
    h.widenedTo = { from, to };
  }

  // Narrowed back only if it is as the pane left it, so a window you have since moved or sized stays as you made it.
  function narrow(h) {
    const was = h.widenedTo;
    h.widenedTo = null;
    if (!was) return;
    const now = h.win.getBounds();
    if (now.x !== was.to.x || now.width !== was.to.width) return;
    h.win.setBounds({ ...now, x: was.from.x, width: was.from.width });
  }

  // Where the page drew the pane's body, in its own pixels; none hides the page, as while the divider is dragged.
  function place(h, p, rect) {
    const zoom = h.win.webContents.getZoomFactor?.() ?? 1;
    const ok = rect && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(rect[k]));
    p.rect = ok ? Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, Math.max(0, Math.round(rect[k] * zoom))])) : null;
    if (p.rect && !p.view && p.url && !p.error) return load(h, p, p.url);
    layout(h, p);
  }

  function keepWidth(h, width) {
    if (!Number.isFinite(width)) return;
    h.width = clampWidth(width);
    keep(h);
    tell(h);
  }

  function go(h, key, text) {
    if (h.kind !== 'window' && keyed(key) && !h.tabs.has(key)) open(h, key);
    const p = pageOf(h, key);
    if (!p) return;
    const url = addressOf(text);
    if (!url) {
      p.error = { url: null, text: `Only web addresses open here, not ${String(text).trim()}.` };
      layout(h, p);
      return tell(h);
    }
    if (h.kind === 'window' && !h.open) open(h);
    load(h, p, url);
  }

  function reload(h, p) {
    if (p.error?.url) return load(h, p, p.error.url);
    if (p.view) p.view.webContents.reload();
  }

  function load(h, p, url) {
    viewOf(h, p);
    p.error = null;
    p.url = url;
    keep(h);
    p.view.webContents.loadURL(url).catch(() => {});
    layout(h, p);
    tell(h);
  }

  function viewOf(h, p) {
    if (p.view) return p.view;
    const partition = partitionFor(h.id);
    prepare(partition);
    const view = new WebContentsView({ webPreferences: { ...safePage, partition } });
    const contents = view.webContents;
    guard(h, p, contents);
    const changed = () => tell(h);
    const loading = (now) => () => {
      p.loading = now;
      changed();
    };
    contents.on('did-start-loading', loading(true));
    contents.on('did-stop-loading', loading(false));
    contents.on('page-title-updated', (event, title) => {
      p.title = title;
      if (h.kind !== 'window') keep(h);
      changed();
    });
    contents.on('did-navigate', (event, url) => arrived(h, p, url));
    contents.on('did-navigate-in-page', (event, url, isMainFrame) => isMainFrame && arrived(h, p, url));
    contents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === ABORTED) return;
      p.error = { url, text: failure(url, code, description) };
      layout(h, p);
      changed();
    });
    contents.on('render-process-gone', () => {
      p.error = { url: p.url, text: 'The page stopped working.' };
      layout(h, p);
      changed();
    });
    h.win.contentView.addChildView(view);
    p.view = view;
    return view;
  }

  function arrived(h, p, url) {
    p.url = url;
    p.error = null;
    keep(h);
    layout(h, p);
    tell(h);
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

  // A link that opens a tab opens in a new one beside it on the dashboard, and in place beside Claude Code;
  // a popup, such as a sign-in, opens over the window; anything not on the web stays out.
  function guard(h, p, contents) {
    contents.setWindowOpenHandler(({ url, disposition }) => {
      if (!webAllows(url)) return refuse(url);
      if (disposition === 'new-window') return { action: 'allow', overrideBrowserWindowOptions: { ...POPUP, parent: h.win } };
      if (h.kind !== 'window' && h.tabs.size < TABS) load(h, addPage(h, `t${(h.made += 1).toString(36)}${Date.now().toString(36)}`, { opener: p.key }), url);
      else load(h, p, url);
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
        load(h, p, url);
        return { action: 'deny' };
      });
      popup.webContents.on('will-navigate', keepToWeb);
      popup.webContents.on('will-redirect', keepToWeb);
    });
  }

  function refuse(url) {
    log(`kept a ${parse(url)?.protocol ?? 'strange'} link from opening in the app's browser`);
    return { action: 'deny' };
  }

  function sendOut(url) {
    const host = parse(url)?.host || 'a link';
    Promise.resolve()
      .then(() => openExternal(url))
      .then(() => log(`sent ${host} from the app's browser to your browser`), (err) => log(`kept ${host} in the app's browser: ${err.message}`));
  }

  // The page shows through where the view is hidden: before anything has loaded, when it failed, or with the pane shut.
  function layout(h, p) {
    if (!p.view) return;
    const shown = (h.kind !== 'window' || h.open) && Boolean(p.rect) && !p.error && p.rect.width > 0 && p.rect.height > 0;
    if (shown) p.view.setBounds(p.rect);
    p.view.setVisible(shown);
  }

  function describe(p) {
    const history = p.view?.webContents.navigationHistory;
    return {
      url: p.url,
      title: p.title,
      loading: p.loading,
      canGoBack: Boolean(history?.canGoBack()),
      canGoForward: Boolean(history?.canGoForward()),
      error: p.error?.text ?? null,
    };
  }

  function tell(h) {
    const contents = h.win.webContents;
    if (contents.isDestroyed()) return;
    if (h.kind === 'window') return contents.send('browser:state', { open: h.open, width: h.width, ...describe(h.tabs.get(BESIDE)) });
    contents.send('browser:state', { tabs: [...h.tabs.values()].map((p) => ({ key: p.key, ...describe(p), opener: p.opener })) });
  }

  // A view's page lives on after its window closes unless it is closed too.
  function drop(win) {
    const h = hosts.get(win);
    hosts.delete(win);
    for (const p of h?.tabs.values() ?? []) if (p.view && !p.view.webContents.isDestroyed()) p.view.webContents.close();
  }

  return { hosts };
}
