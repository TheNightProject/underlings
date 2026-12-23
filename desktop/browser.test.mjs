import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { addressOf, createBrowser, failure, PANE, partitionFor, SEARCH, webAllows, widened } from './browser.mjs';

const SAFE = { contextIsolation: true, nodeIntegration: false, sandbox: true };
const AREA = { x: 0, y: 25, width: 1800, height: 1100 };

class FakeContents extends EventEmitter {
  url = '';
  loaded = [];
  sent = [];
  went = [];
  closed = false;
  openHandler = null;
  navigationHistory = {
    canGoBack: () => this.loaded.length > 1,
    canGoForward: () => false,
    goBack: () => this.went.push('back'),
    goForward: () => this.went.push('forward'),
  };

  loadURL(url) {
    this.loaded.push(url);
    this.url = url;
    return Promise.resolve();
  }

  setWindowOpenHandler(fn) {
    this.openHandler = fn;
  }

  send(channel, value) {
    this.sent.push([channel, value]);
  }

  reload() {
    this.went.push('reload');
  }

  stop() {
    this.went.push('stop');
  }

  getZoomFactor() {
    return 1;
  }

  close() {
    this.closed = true;
  }

  isDestroyed() {
    return this.closed;
  }

  lastState() {
    return this.sent.filter(([channel]) => channel === 'browser:state').at(-1)?.[1];
  }
}

class FakeWindow extends EventEmitter {
  webContents = new FakeContents();
  children = [];
  contentView = {
    addChildView: (view) => this.children.push(view),
    removeChildView: (view) => { this.children = this.children.filter((v) => v !== view); },
  };

  constructor(bounds = { x: 100, y: 80, width: 920, height: 640 }) {
    super();
    this.bounds = bounds;
  }

  getBounds() {
    return { ...this.bounds };
  }

  setBounds(bounds) {
    this.bounds = { ...bounds };
  }
}

class FakeView {
  static made = [];
  webContents = new FakeContents();
  visible = null;

  constructor({ webPreferences }) {
    this.webPreferences = webPreferences;
    FakeView.made.push(this);
  }

  setBounds(bounds) {
    this.bounds = bounds;
  }

  setVisible(on) {
    this.visible = on;
  }
}

function setup({ remembered = {}, bounds } = {}) {
  FakeView.made = [];
  const out = [];
  const logged = [];
  const files = new Map([['default', { ...remembered }]]);
  const sessions = new Map();
  const ipcMain = new EventEmitter();
  const win = new FakeWindow(bounds);
  const stranger = new FakeWindow();
  const dashboard = new FakeWindow({ x: 0, y: 25, width: 1400, height: 900 });
  const browser = createBrowser({
    electron: {
      WebContentsView: FakeView,
      ipcMain,
      session: {
        fromPartition(name) {
          if (!sessions.has(name)) sessions.set(name, Object.assign(new EventEmitter(), { name, setUserAgent(ua) { this.ua = ua; }, setPermissionRequestHandler(fn) { this.permit = fn; } }));
          return sessions.get(name);
        },
      },
    },
    safePage: SAFE,
    chromeVersion: '152.0.7977.167',
    openExternal: async (url) => out.push(url),
    saved: (id, kind) => ({ read: () => ({ ...files.get(kind === 'panel' ? 'panel' : id) }), write: (value) => files.set(kind === 'panel' ? 'panel' : id, value) }),
    windowOf: (event) => {
      if (event.sender === win.webContents) return { id: 'default', kind: 'window', win };
      if (event.sender === dashboard.webContents) return { id: 'default', kind: 'panel', win: dashboard };
      return null;
    },
    areaOf: () => AREA,
    log: (text) => logged.push(text),
  });
  const send = (channel, ...args) => ipcMain.emit(channel, { sender: win.webContents }, ...args);
  const page = () => FakeView.made.at(-1)?.webContents;
  const fromDashboard = (channel, ...args) => ipcMain.emit(channel, { sender: dashboard.webContents }, ...args);
  return { browser, out, logged, sessions, ipcMain, win, stranger, dashboard, fromDashboard, files, send, page, saved: () => files.get('default'), state: () => win.webContents.lastState() };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function navigation(url) {
  return { url, isMainFrame: true, prevented: false, preventDefault() { this.prevented = true; } };
}

test('the address bar takes a link as it is, a local host over plain http, a site over https, and searches for anything else', () => {
  assert.equal(addressOf('localhost:3000'), 'http://localhost:3000/');
  assert.equal(addressOf(' 127.0.0.1:5173/orders?x=1 '), 'http://127.0.0.1:5173/orders?x=1');
  assert.equal(addressOf('shop.test/cart'), 'http://shop.test/cart');
  assert.equal(addressOf('api.localhost:8080'), 'http://api.localhost:8080/');
  assert.equal(addressOf('gitlab.com/acme/order-book/-/merge_requests/898'), 'https://gitlab.com/acme/order-book/-/merge_requests/898');
  assert.equal(addressOf('example.com:8443'), 'https://example.com:8443/');
  assert.equal(addressOf('HTTP://localhost:3000/a'), 'http://localhost:3000/a');
  assert.equal(addressOf('react suspense'), SEARCH + 'react%20suspense');
  assert.equal(addressOf('vitest'), SEARCH + 'vitest');
  for (const text of ['', '   ', 'javascript:alert(1)', 'file:///etc/passwd', 'mailto:frank@example.com', 'vscode://file/x']) assert.equal(addressOf(text), null, text);
});

test('it only ever shows the web', () => {
  for (const url of ['http://localhost:3000/', 'https://example.com/', 'about:blank']) assert.equal(webAllows(url), true, url);
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'chrome://settings', 'slack://open', 'data:text/html,x', 'nonsense']) assert.equal(webAllows(url), false, url);
});

test('a page that did not load says why in plain words', () => {
  assert.equal(failure('http://localhost:3000/', -102, 'ERR_CONNECTION_REFUSED'), 'Nothing answered at localhost:3000. Is it running?');
  assert.equal(failure('https://nowhere.example/', -105, 'ERR_NAME_NOT_RESOLVED'), 'There is no site at nowhere.example.');
  assert.equal(failure('https://example.com/', -200, 'ERR_CERT_DATE_INVALID'), 'example.com did not load (ERR_CERT_DATE_INVALID).');
});

test('pinning it widens the window to the right for the pane, as far as the screen goes, and unpinning narrows it back', () => {
  assert.deepEqual(widened({ x: 100, y: 80, width: 920, height: 640 }, AREA, 560), { x: 100, y: 80, width: 1480, height: 640 });
  assert.deepEqual(widened({ x: 1000, y: 80, width: 920, height: 640 }, AREA, 560), { x: 320, y: 80, width: 1480, height: 640 }, 'at the edge it moves left');
  assert.deepEqual(widened({ x: 0, y: 80, width: 1500, height: 640 }, AREA, 560), { x: 0, y: 80, width: 1800, height: 640 }, 'never wider than the screen');
  const { win, send, state, saved } = setup();
  send('browser:open');
  assert.deepEqual(win.bounds, { x: 100, y: 80, width: 1480, height: 640 });
  assert.equal(state().open, true);
  assert.equal(saved().open, true, 'it stays pinned across restarts');
  send('browser:close');
  assert.deepEqual(win.bounds, { x: 100, y: 80, width: 920, height: 640 });
  assert.equal(state().open, false);
  assert.equal(saved().open, false);
});

test('a window you moved or sized while it was pinned stays as you made it', () => {
  const { win, send } = setup();
  send('browser:open');
  win.bounds = { x: 40, y: 80, width: 1600, height: 700 };
  send('browser:close');
  assert.deepEqual(win.bounds, { x: 40, y: 80, width: 1600, height: 700 });
});

test('it opens as it was left: pinned, at its width, on its page, with the window as it is', () => {
  const { win, send, state, page } = setup({ remembered: { open: true, width: 700, url: 'http://localhost:3000/orders' } });
  send('browser:ready');
  assert.deepEqual(state(), { open: true, width: 700, url: 'http://localhost:3000/orders', title: '', loading: false, canGoBack: false, canGoForward: false, error: null });
  assert.deepEqual(page().loaded, ['http://localhost:3000/orders'], 'the page it was left on loads as the window opens');
  send('browser:ready');
  assert.equal(FakeView.made.length, 1, 'and a reload of the window\'s page does not load it again');
  assert.deepEqual(win.bounds, { x: 100, y: 80, width: 920, height: 640 }, 'its saved size already has room for the pane');
  const fresh = setup({ remembered: { open: false, width: 5, url: 'file:///etc/passwd' } });
  fresh.send('browser:ready');
  assert.equal(fresh.state().width, PANE.min);
  assert.equal(fresh.state().url, null, 'a saved address that is not the web is forgotten');
  assert.equal(FakeView.made.length, 0, 'and unpinned, nothing loads');
});

test('only its own Claude Code window drives it', () => {
  const { ipcMain, stranger, win } = setup();
  ipcMain.emit('browser:open', { sender: stranger.webContents });
  ipcMain.emit('browser:go', { sender: stranger.webContents }, 'example.com');
  assert.deepEqual(win.webContents.sent, []);
  assert.deepEqual(FakeView.made, []);
});

test('a page loads in its own sandboxed view, in a persistent partition of its own with a plain Chrome user agent, and shows where the page drew the pane', async () => {
  const { win, send, page, sessions, state, saved } = setup();
  send('browser:open');
  send('browser:place', { x: 926.4, y: 40, width: 554, height: 600 });
  send('browser:go', 'localhost:3000');
  const [view] = FakeView.made;
  assert.deepEqual(view.webPreferences, { ...SAFE, partition: partitionFor('default') });
  assert.equal(partitionFor('default'), 'persist:browser-default');
  assert.deepEqual(win.children, [view]);
  assert.deepEqual(page().loaded, ['http://localhost:3000/']);
  assert.deepEqual(view.bounds, { x: 926, y: 40, width: 554, height: 600 });
  assert.equal(view.visible, true);
  const ses = sessions.get('persist:browser-default');
  assert.match(ses.ua, /Chrome\/152\.0\.0\.0 Safari/);
  assert.doesNotMatch(ses.ua, /Electron/);
  const allowed = (permission) => new Promise((resolve) => ses.permit(null, permission, resolve));
  assert.equal(await allowed('clipboard-sanitized-write'), true);
  for (const permission of ['media', 'geolocation', 'notifications', 'openExternal']) assert.equal(await allowed(permission), false, permission);
  page().emit('did-navigate', {}, 'http://localhost:3000/orders');
  page().emit('page-title-updated', {}, 'Orders');
  assert.equal(state().url, 'http://localhost:3000/orders');
  assert.equal(state().title, 'Orders');
  assert.equal(saved().url, 'http://localhost:3000/orders', 'and it comes back to that page next time');
  send('browser:go', 'example.com');
  assert.equal(FakeView.made.length, 1, 'one view, reused');
});

test('the toolbar goes back, forward, reloads, stops, and sends the page to your browser', async () => {
  const { send, page, out } = setup();
  send('browser:open');
  send('browser:go', 'localhost:3000');
  for (const verb of ['back', 'forward', 'reload', 'stop', 'nonsense']) send('browser:run', verb);
  assert.deepEqual(page().went, ['back', 'forward', 'reload', 'stop']);
  send('browser:run', 'outside');
  await settle();
  assert.deepEqual(out, ['http://localhost:3000/']);
});

test('a page that failed hides the view to say why, and Try again loads it again', () => {
  const { send, page, state } = setup();
  send('browser:open');
  send('browser:place', { x: 926, y: 40, width: 554, height: 600 });
  send('browser:go', 'localhost:3000');
  const [view] = FakeView.made;
  page().emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'http://localhost:3000/', true);
  page().emit('did-fail-load', {}, -102, 'ERR_CONNECTION_REFUSED', 'http://localhost:3000/frame', false);
  assert.equal(state().error, null, 'an abort or a frame failing is not the page failing');
  page().emit('did-fail-load', {}, -102, 'ERR_CONNECTION_REFUSED', 'http://localhost:3000/', true);
  assert.equal(state().error, 'Nothing answered at localhost:3000. Is it running?');
  assert.equal(view.visible, false);
  send('browser:run', 'reload');
  assert.deepEqual(page().loaded, ['http://localhost:3000/', 'http://localhost:3000/']);
  page().emit('did-navigate', {}, 'http://localhost:3000/');
  assert.equal(state().error, null);
  assert.equal(view.visible, true);
});

test('typing something that is not the web says so and loads nothing', () => {
  const { send, state } = setup();
  send('browser:open');
  send('browser:go', 'file:///etc/passwd');
  assert.equal(state().error, 'Only web addresses open here, not file:///etc/passwd.');
  assert.deepEqual(FakeView.made, []);
});

test('a link to a new tab opens in the pane, a popup such as a sign-in opens over the window, and nothing off the web opens at all', () => {
  const { win, send, page, logged } = setup();
  send('browser:open');
  send('browser:go', 'localhost:3000');
  const opened = page().openHandler;
  assert.deepEqual(opened({ url: 'https://docs.example.com/', disposition: 'foreground-tab' }), { action: 'deny' });
  assert.equal(page().loaded.at(-1), 'https://docs.example.com/');
  assert.deepEqual(opened({ url: 'https://auth.example.com/authorize', disposition: 'new-window' }), { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, parent: win } });
  assert.deepEqual(opened({ url: 'vscode://file/x', disposition: 'foreground-tab' }), { action: 'deny' });
  for (const type of ['will-navigate', 'will-redirect']) {
    const off = navigation('slack://open');
    page().emit(type, off);
    assert.equal(off.prevented, true, type);
    const on = navigation('https://example.com/next');
    page().emit(type, on);
    assert.equal(on.prevented, false, type);
  }
  assert.ok(logged.some((line) => /kept a vscode: link/.test(line)));
  const popup = new FakeContents();
  page().emit('did-create-window', { webContents: popup });
  assert.deepEqual(popup.openHandler({ url: 'https://example.com/done' }), { action: 'deny' });
  assert.equal(page().loaded.at(-1), 'https://example.com/done', 'what the popup opens comes back to the pane');
  const fromPopup = navigation('file:///etc/passwd');
  popup.emit('will-navigate', fromPopup);
  assert.equal(fromPopup.prevented, true);
});

test('a download goes to your browser instead', async () => {
  const { send, sessions, out } = setup();
  send('browser:open');
  send('browser:go', 'localhost:3000');
  const event = { prevented: false, preventDefault() { this.prevented = true; } };
  sessions.get('persist:browser-default').emit('will-download', event, { getURL: () => 'http://localhost:3000/report.csv' });
  await settle();
  assert.equal(event.prevented, true);
  assert.deepEqual(out, ['http://localhost:3000/report.csv']);
});

test('unpinned, or placed nowhere while the divider is dragged, the view is hidden; its width is kept as dragged', () => {
  const { send, state, saved } = setup();
  send('browser:open');
  send('browser:place', { x: 926, y: 40, width: 554, height: 600 });
  send('browser:go', 'localhost:3000');
  const [view] = FakeView.made;
  send('browser:place', null);
  assert.equal(view.visible, false);
  send('browser:width', 2.5e9);
  assert.equal(state().width, PANE.max);
  send('browser:width', 640.4);
  assert.equal(state().width, 640);
  assert.equal(saved().width, 640);
  send('browser:place', { x: 840, y: 40, width: 640, height: 600 });
  assert.equal(view.visible, true);
  send('browser:close');
  assert.equal(view.visible, false);
});

test('closing the Claude Code window closes the page with it', () => {
  const { win, send, page } = setup();
  send('browser:open');
  send('browser:go', 'localhost:3000');
  win.emit('closed');
  assert.equal(page().closed, true);
});

const tabState = (extra = {}) => ({ url: null, title: '', loading: false, canGoBack: false, canGoForward: false, error: null, opener: null, ...extra });

test('the dashboard has tabs of its own, kept apart from the Claude Code window\'s, that never resize its window', () => {
  const { dashboard, fromDashboard, send, files, win } = setup();
  fromDashboard('browser:open', 'b1');
  fromDashboard('browser:place', { x: 600, y: 60, width: 700, height: 560 }, 'b1');
  fromDashboard('browser:go', 'localhost:5173', 'b1');
  assert.deepEqual(dashboard.bounds, { x: 0, y: 25, width: 1400, height: 900 });
  assert.deepEqual(dashboard.children, [FakeView.made[0]]);
  assert.equal(FakeView.made[0].webPreferences.partition, 'persist:browser-default', 'the same sign-ins as the Claude Code window\'s');
  assert.equal(FakeView.made[0].visible, true);
  assert.deepEqual(files.get('panel'), { tabs: [{ key: 'b1', url: 'http://localhost:5173/', title: '' }] });
  assert.deepEqual(dashboard.webContents.lastState(), { tabs: [{ key: 'b1', ...tabState({ url: 'http://localhost:5173/' }) }] });
  send('browser:ready');
  assert.equal(win.webContents.lastState().open, false, 'the Claude Code window\'s is its own');
  assert.equal(files.get('default').open, undefined);
});

test('each tab is a page of its own; closing one closes its page, and nothing but a tab\'s own key reaches it', () => {
  const { dashboard, fromDashboard, files } = setup();
  fromDashboard('browser:go', 'localhost:3000', 'b1');
  fromDashboard('browser:go', 'example.com', 'b2');
  const [one, two] = FakeView.made;
  assert.deepEqual(dashboard.children, [one, two]);
  assert.deepEqual(one.webContents.loaded, ['http://localhost:3000/']);
  assert.deepEqual(two.webContents.loaded, ['https://example.com/']);
  fromDashboard('browser:place', { x: 10, y: 10, width: 400, height: 300 }, 'b2');
  assert.equal(two.visible, true);
  assert.equal(one.visible, false, 'a tab placed nowhere is hidden');
  fromDashboard('browser:run', 'back', 'b1');
  assert.deepEqual([one.webContents.went, two.webContents.went], [['back'], []]);
  fromDashboard('browser:close', 'b1');
  assert.equal(one.webContents.closed, true);
  assert.deepEqual(dashboard.children, [two]);
  assert.deepEqual(dashboard.webContents.lastState().tabs.map((t) => t.key), ['b2']);
  assert.deepEqual(files.get('panel').tabs.map((t) => t.key), ['b2']);
  for (const key of [undefined, '', '../x', 'a b', 'x'.repeat(41)]) fromDashboard('browser:open', key);
  fromDashboard('browser:go', 'example.com', 'no such/key');
  assert.deepEqual(dashboard.webContents.lastState().tabs.map((t) => t.key), ['b2']);
  for (let n = 0; n < 30; n++) fromDashboard('browser:open', 'many' + n);
  assert.equal(dashboard.webContents.lastState().tabs.length, 24, 'and there is a limit');
});

test('the dashboard\'s tabs come back as they were left, each loading only once it is in view', () => {
  const again = setup();
  again.files.set('panel', { tabs: [{ key: 'b1', url: 'http://localhost:3000/', title: 'Orders' }, { key: 'b2', url: 'file:///etc/passwd' }, { key: '../no', url: 'https://example.com/' }] });
  again.fromDashboard('browser:ready');
  assert.deepEqual(again.dashboard.webContents.lastState(), { tabs: [{ key: 'b1', ...tabState({ url: 'http://localhost:3000/', title: 'Orders' }) }, { key: 'b2', ...tabState() }] });
  assert.equal(FakeView.made.length, 0, 'nothing loads until it is seen');
  again.fromDashboard('browser:place', { x: 10, y: 10, width: 400, height: 300 }, 'b1');
  assert.deepEqual(FakeView.made[0].webContents.loaded, ['http://localhost:3000/']);
  assert.equal(FakeView.made[0].visible, true);
  const older = setup();
  older.files.set('panel', { open: true, width: 560, url: 'http://localhost:5173/' });
  older.fromDashboard('browser:ready');
  assert.deepEqual(older.dashboard.webContents.lastState().tabs.map((t) => [t.key, t.url]), [['b0', 'http://localhost:5173/']], 'the page an older version kept is its first tab');
});

test('on the dashboard a link to a new tab opens in a new tab beside it, and a page\'s title is kept for its tab', () => {
  const { fromDashboard, dashboard, files } = setup();
  fromDashboard('browser:go', 'localhost:3000', 'b1');
  const [first] = FakeView.made;
  assert.deepEqual(first.webContents.openHandler({ url: 'https://docs.example.com/', disposition: 'foreground-tab' }), { action: 'deny' });
  assert.equal(first.webContents.loaded.length, 1, 'the page it came from stays put');
  const tabs = dashboard.webContents.lastState().tabs;
  assert.equal(tabs.length, 2);
  assert.equal(tabs[1].opener, 'b1');
  assert.equal(tabs[1].url, 'https://docs.example.com/');
  assert.deepEqual(FakeView.made[1].webContents.loaded, ['https://docs.example.com/']);
  first.webContents.emit('page-title-updated', {}, 'Orders');
  assert.equal(files.get('panel').tabs[0].title, 'Orders');
});
