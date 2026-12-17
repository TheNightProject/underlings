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

async function claudeWindow({ search = '?t=test&window=terminal', browser = true } = {}) {
  const posts = [];
  const k = kit({ browser });
  const page = await openPage({
    search,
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

test('the Claude Code window offers a browser to pin to its right, and nowhere else does', async () => {
  const page = await claudeWindow();
  assert.ok(toggle(page));
  assert.equal(toggle(page).getAttribute('title'), 'Pin a browser to the right of Claude Code');
  assert.equal(page.$('#claude-browser').hidden, true, 'not until it is pinned');
  for (const other of [await claudeWindow({ search: '?t=test' }), await claudeWindow({ browser: false })]) {
    assert.equal(toggle(other), null);
    assert.equal(other.$('#claude-browser'), null);
  }
  assert.deepEqual(page.errors, []);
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
