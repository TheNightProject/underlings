import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPage } from './testkit.mjs';

const AT = '2026-11-11T12:00:00Z';
const LOCAL = 'http://localhost:3000/orders';

function snapshot() {
  return {
    generatedAt: AT, shell: 'app', version: { ui: 1, lib: 1, worker: 1, loaded: 1 }, agents: [], artifacts: [],
    attention: { cards: [], agents: [], system: [], count: 0, prefs: {}, toasts: [], offers: [] },
    claude: { available: true, tools: true, current: null, history: [], cwd: '/work', canPopOut: true, poppedOut: true, onTop: true, titles: {} },
    claudeCode: { available: true, asking: false },
    matrix: {
      available: true, me: 'frank', paused: false, holdSeconds: null, holdWhileReviewing: false,
      inbox: { fetchedAt: AT, loading: false, error: null, repoCount: 1, rows: [] },
      fullAuto: [], roster: [], watches: [], verdicts: {}, queue: [], runs: [], autoPasses: [],
    },
  };
}

const closed = (extra = {}) => ({ open: false, width: 560, url: null, title: '', loading: false, canGoBack: false, canGoForward: false, error: null, ...extra });
const pinned = (extra = {}) => closed({ open: true, ...extra });

// The app's preload, xterm.js and the browser's bridge, as far as the Claude Code window uses them.
function kit({ browser = true } = {}) {
  const sent = [];
  const terms = [];
  const listeners = [];
  const globals = {
    ccTerminal: { attach() {}, write() {}, resize() {}, onData() {} },
    Terminal: class {
      constructor(options) {
        Object.assign(this, { options, cols: 90, rows: 30 });
        this.buffer = { active: { type: 'normal', length: 0, baseY: 0, viewportY: 0, cursorY: 0, getNullCell: () => ({}), getLine: () => undefined }, onBufferChange() {} };
        terms.push(this);
      }
      loadAddon(addon) { if (addon.follow) this.follow = addon.follow; }
      registerLinkProvider() {}
      attachCustomKeyEventHandler() {}
      open(parent) { Object.assign(this, { parent, element: parent }); }
      onWriteParsed() {}
      onScroll() {}
      onData() {}
      onResize() {}
      registerMarker() { return { line: 0, isDisposed: false, dispose() {} }; }
      registerDecoration() { return null; }
      write() {}
      focus() {}
    },
    FitAddon: { FitAddon: class Fit { fit() {} } },
    WebLinksAddon: { WebLinksAddon: class WebLinks { constructor(follow) { this.follow = follow; } } },
    ResizeObserver: class { observe() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  if (browser) {
    globals.ccBrowser = Object.fromEntries(['open', 'close', 'place', 'go', 'run', 'width'].map((verb) => [verb, (...args) => sent.push([verb, ...args])]));
    globals.ccBrowser.onState = (fn) => listeners.push(fn);
  }
  return { sent, terms, globals, tell: (state) => listeners.forEach((fn) => fn(state)) };
}

async function claudeWindow({ search = '?t=test&window=terminal', browser = true, storage } = {}) {
  const posts = [];
  const k = kit({ browser });
  const page = await openPage({
    search, storage,
    globals: k.globals,
    respond(path, init) {
      if (init?.method === 'POST') posts.push([path, JSON.parse(init.body)]);
      return init?.method === 'POST' ? { ok: true, text: 'Opened in your browser' } : null;
    },
  });
  page.show(snapshot(), 'overview');
  await page.settle(30);
  const body = () => page.$('#claude-browser .bw-body');
  const at = (rect) => { body().getBoundingClientRect = () => rect; };
  // Made in the page's realm, so compared as plain data.
  const sent = () => JSON.parse(JSON.stringify(k.sent.splice(0)));
  return Object.assign(page, { posts, kit: k, sent, body, at, tell: (state) => k.tell(state) });
}

const toggle = (page) => page.$('#browser-toggle');
const buttonIn = (page, label) => page.$$('#claude-browser button').find((b) => b.getAttribute('title') === label || b.textContent === label);
const RECT = { left: 926, top: 41, right: 1480, bottom: 640, width: 554, height: 599 };

test('the Claude Code window offers a browser to pin to its right; the dashboard has its own in the rail; a page without the app has neither', async () => {
  const page = await claudeWindow();
  assert.ok(toggle(page));
  assert.equal(toggle(page).getAttribute('title'), 'Pin a browser to the right of Claude Code');
  assert.equal(page.$('#claude-browser').hidden, true, 'not until it is pinned');
  assert.equal(page.$('#open-browser'), null);
  const dashboard = await claudeWindow({ search: '?t=test' });
  assert.equal(toggle(dashboard), null, 'the dashboard\'s is not pinned beside anything');
  assert.ok(dashboard.$('#open-browser'));
  const bare = await claudeWindow({ browser: false });
  assert.equal(toggle(bare), null);
  assert.equal(bare.$('#claude-browser') === null && bare.$('#open-browser') === null, true);
  assert.deepEqual(page.errors, []);
  assert.deepEqual(dashboard.errors, []);
});

test('pinning it shows the pane at its width beside Claude Code, and tells the app where its page goes', async () => {
  const page = await claudeWindow();
  page.tell(closed());
  page.sent();
  toggle(page).click();
  assert.deepEqual(page.sent(), [['open']]);
  page.at(RECT);
  page.tell(pinned({ width: 600 }));
  const pane = page.$('#claude-browser');
  assert.equal(pane.hidden, false);
  assert.equal(page.$('.bw-split').hidden, false);
  assert.equal(pane.style.width, '600px');
  assert.equal(toggle(page).getAttribute('aria-pressed'), 'true');
  assert.equal(toggle(page).getAttribute('title'), 'Unpin the browser');
  assert.ok(page.document.body.classList.contains('browsing'), 'toasts move left, clear of it');
  assert.deepEqual(page.sent(), [['place', { x: 926, y: 41, width: 554, height: 599 }]]);
  assert.match(page.body().textContent, /such as localhost:3000/, 'with nothing loaded it says how to start');
  toggle(page).click();
  assert.deepEqual(page.sent(), [['close']]);
  page.tell(closed());
  assert.equal(pane.hidden, true);
  assert.equal(page.document.body.classList.contains('browsing'), false);
  assert.deepEqual(page.sent(), [], 'an unpinned pane is placed nowhere');
});

test('the address bar goes where you type, Escape puts back where it is, and it follows the page', async () => {
  const page = await claudeWindow();
  page.tell(pinned({ url: LOCAL, title: 'Orders', canGoBack: true }));
  const address = page.$('#claude-browser .bw-address');
  assert.equal(address.value, LOCAL);
  page.sent();
  address.value = 'localhost:5173';
  page.fire(address, 'keydown', { key: 'Enter' });
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'go'), [['go', 'localhost:5173']]);
  address.value = 'half typed';
  page.fire(address, 'keydown', { key: 'Escape' });
  assert.equal(address.value, LOCAL);
  assert.equal(buttonIn(page, 'Back').disabled, false);
  assert.equal(buttonIn(page, 'Forward').disabled, true);
  for (const label of ['Back', 'Reload', 'Open in your browser']) buttonIn(page, label).click();
  assert.deepEqual(page.sent(), [['run', 'back'], ['run', 'reload'], ['run', 'outside']]);
  page.tell(pinned({ url: LOCAL, loading: true }));
  buttonIn(page, 'Stop').click();
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'run'), [['run', 'stop']]);
  buttonIn(page, 'Unpin the browser').click();
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'close'), [['close']]);
});

test('⌘L takes you to its address while it is pinned', async () => {
  const page = await claudeWindow();
  page.tell(closed());
  page.fire(page.document.body, 'keydown', { key: 'l', metaKey: true });
  assert.notEqual(page.document.activeElement, page.$('#claude-browser .bw-address'));
  page.tell(pinned());
  page.fire(page.document.body, 'keydown', { key: 'l', metaKey: true });
  assert.equal(page.document.activeElement, page.$('#claude-browser .bw-address'));
});

test('a page that did not load says why where it would be, with Try again', async () => {
  const page = await claudeWindow();
  page.tell(pinned({ url: 'http://localhost:3000/', error: 'Nothing answered at localhost:3000. Is it running?' }));
  assert.match(page.body().textContent, /Nothing answered at localhost:3000\. Is it running\?/);
  page.sent();
  buttonIn(page, 'Try again').click();
  assert.deepEqual(page.sent(), [['run', 'reload']]);
  page.tell(pinned({ url: LOCAL }));
  assert.equal(page.body().textContent, '', 'a page that loaded covers the note');
});

test('while it is pinned a web link clicked in Claude Code opens beside it; unpinned, it goes to your browser as before', async () => {
  const page = await claudeWindow();
  const [term] = page.kit.terms;
  page.tell(pinned());
  page.sent();
  term.follow({}, 'http://localhost:3000/orders');
  term.options.linkHandler.activate({}, 'https://example.com/docs');
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'go'), [['go', 'http://localhost:3000/orders'], ['go', 'https://example.com/docs']]);
  assert.deepEqual(page.posts, []);
  page.tell(closed());
  term.follow({}, 'http://localhost:3000/orders');
  await page.settle(10);
  assert.deepEqual(page.posts, [['/api/open', { url: 'http://localhost:3000/orders' }]]);
});

test('dragging the divider sizes the pane, hiding the page meanwhile so the drag is not lost over it, and keeps the width', async () => {
  const page = await claudeWindow();
  page.tell(pinned({ url: LOCAL }));
  page.sent();
  const pane = page.$('#claude-browser');
  pane.parentElement.getBoundingClientRect = () => ({ left: 0, top: 41, right: 1480, bottom: 640, width: 1480, height: 599 });
  page.fire(page.$('.bw-split'), 'pointerdown', { clientX: 920 });
  assert.deepEqual(page.sent(), [['place', null]]);
  const atWindow = (type, init) => page.window.fire({ type, ...init }, false);
  atWindow('pointermove', { clientX: 780 });
  assert.equal(pane.style.width, '700px');
  atWindow('pointermove', { clientX: 1400 });
  assert.equal(pane.style.width, '320px', 'never narrower than it can be used');
  atWindow('pointermove', { clientX: 10 });
  assert.equal(pane.style.width, '1120px', 'and never so wide Claude Code has no room');
  pane.getBoundingClientRect = () => ({ width: 1120 });
  page.at(RECT);
  atWindow('pointerup', {});
  assert.deepEqual(page.sent(), [['width', 1120], ['place', { x: 926, y: 41, width: 554, height: 599 }]]);
  atWindow('pointermove', { clientX: 500 });
  assert.equal(pane.style.width, '1120px', 'the drag has ended');
});

const keep = () => {
  const kept = new Map();
  return { kept, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
};

// The dashboard's own browser, a panel opened from the rail beside Ask Claude.
function dashboard({ storage = keep() } = {}) {
  return claudeWindow({ search: '?t=test', storage });
}


test('Browser sits under Ask Claude in the rail, with B, and opens a panel of its own that Esc closes', async () => {
  const page = await dashboard();
  const rail = page.$('#open-browser');
  const order = rail.parentNode.childNodes.filter((n) => n.nodeType === 1).map((n) => n.getAttribute('id'));
  assert.deepEqual(order.slice(order.indexOf('ask-claude'), order.indexOf('ask-claude') + 2), ['ask-claude', 'open-browser'], 'just under Ask Claude');
  assert.match(rail.textContent, /Browser/);
  assert.equal(rail.querySelector('kbd').textContent, 'B');
  page.tell(closed());
  page.sent();
  rail.click();
  assert.deepEqual(page.sent(), [['open']]);
  page.at(RECT);
  page.tell(pinned());
  const panel = page.$('#browser-panel');
  assert.equal(panel.hidden, false);
  assert.equal(rail.getAttribute('aria-pressed'), 'true');
  assert.equal(page.document.activeElement === page.$('#browser-panel .bw-address'), true, 'with nothing loaded, you type where to go');
  assert.deepEqual(page.sent(), [['place', { x: 926, y: 41, width: 554, height: 599 }]]);
  assert.equal(page.$('#browser-panel button[title="Unpin the browser"]') === null, true, 'its own Close is in its header');
  page.$('#browser-panel .bp-head button[title="Close"]').click();
  assert.deepEqual(page.sent(), [['close']]);
  page.tell(closed());
  assert.equal(panel.hidden, true);
  page.fire(page.document.body, 'keydown', { key: 'B', shiftKey: true });
  assert.deepEqual(page.sent(), [['open']], 'B opens it too');
  page.tell(pinned({ url: LOCAL }));
  assert.deepEqual(page.sent(), [['place', { x: 926, y: 41, width: 554, height: 599 }]], 'open again, where it was');
  page.$('#browser-panel').focus();
  page.fire(page.$('#browser-panel'), 'keydown', { key: 'Escape' });
  assert.deepEqual(page.sent(), [['close']]);
  assert.deepEqual(page.errors, []);
});

test('it hides while anything is in front of it, and shows again once nothing is', async () => {
  const page = await dashboard();
  page.at(RECT);
  let front = null;
  page.document.elementFromPoint = (x, y) => (front && x > 1200 && y > 500 ? front : page.body());
  page.tell(pinned({ url: LOCAL }));
  page.sent();
  front = page.$('#ask-claude');
  page.run('browserPlace()');
  assert.deepEqual(page.sent(), [['place', null]], 'a corner is covered');
  page.run('browserPlace()');
  assert.deepEqual(page.sent(), [], 'and it says so once');
  front = null;
  page.run('browserPlace()');
  assert.deepEqual(page.sent(), [['place', { x: 926, y: 41, width: 554, height: 599 }]]);
  page.$('#browser-panel').classList.add('moving');
  page.run('browserPlace()');
  assert.deepEqual(page.sent(), [['place', null]], 'and while it is moved');
});

test('pinned to the right it takes the full height of the window\'s right edge, the dashboard and the Claude panel keep clear of it, and it comes back pinned', async () => {
  const storage = keep();
  const page = await dashboard({ storage });
  page.window.innerWidth = 1600;
  page.window.innerHeight = 900;
  page.tell(pinned({ url: LOCAL }));
  const panel = page.$('#browser-panel');
  const pin = page.$('#browser-pin');
  assert.equal(pin.getAttribute('title'), 'Pin to the right');
  pin.click();
  assert.equal(panel.classList.contains('pinned'), true);
  assert.deepEqual([panel.style.left, panel.style.top, panel.style.width, panel.style.height], ['840px', '0px', '760px', '900px']);
  assert.ok(page.document.body.classList.contains('browser-pinned'));
  assert.equal(page.run('browserReserved()'), 760);
  assert.equal(pin.getAttribute('title'), 'Unpin it from the right');
  assert.equal(pin.getAttribute('aria-pressed'), 'true');
  assert.equal(JSON.parse(storage.kept.get('cc.browser.panel')).pinned, true, 'kept for next time');
  page.run('openClaudePanel(true)');
  const claude = page.$('#claude-panel');
  assert.ok(parseFloat(claude.style.left) + parseFloat(claude.style.width) <= 840, 'the Claude panel stays to its left');
  pin.click();
  assert.equal(panel.classList.contains('pinned'), false);
  assert.equal(page.document.body.classList.contains('browser-pinned'), false);
  assert.equal(page.run('browserReserved()'), 0);
});

test('while it is open, a web link clicked in Claude Code in the panel opens in it, brought in front', async () => {
  const page = await dashboard();
  page.tell(pinned());
  page.sent();
  page.run('openClaudePanel(true)');
  await page.settle(20);
  const term = page.kit.terms.at(-1);
  term.follow({}, 'http://localhost:3000/orders');
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'go'), [['go', 'http://localhost:3000/orders']]);
  assert.equal(page.$('#browser-panel').classList.contains('float-back'), false, 'in front');
  assert.equal(page.$('#claude-panel').classList.contains('float-back'), true);
  page.tell(closed());
  term.follow({}, 'http://localhost:3000/orders');
  await page.settle(10);
  assert.deepEqual(page.posts.filter(([path]) => path === '/api/open'), [['/api/open', { url: 'http://localhost:3000/orders' }]], 'closed, it goes to your browser as before');
});
