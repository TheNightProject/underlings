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


const tab = (key, extra = {}) => ({ key, url: null, title: '', loading: false, canGoBack: false, canGoForward: false, error: null, opener: null, ...extra });
const tabs = (...list) => ({ tabs: list });
const opened = (sent) => sent.filter(([verb]) => verb === 'open').map(([, key]) => key);
const group = (page, i = 0) => page.$$('.dgroup')[i];
const tabNames = (node) => node.querySelectorAll('.dg-tab').map((t) => t.querySelector('.dg-name').textContent);
const selected = (node) => node.querySelectorAll('.dg-tab').map((t) => t.getAttribute('aria-selected') === 'true');
const toolIn = (node, title) => node.querySelectorAll('.dg-tools button').find((b) => b.getAttribute('title') === title);
const at = (node, rect) => { node.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }); };
const kept = (storage) => JSON.parse(storage.kept.get('cc.dock'));

// A press on a tab, a drag across the window, and the let go.
function drag(page, node, from, to) {
  page.fire(node, 'pointerdown', { clientX: from.x, clientY: from.y });
  const atWindow = (type, point) => page.window.fire({ type, clientX: point.x, clientY: point.y }, false);
  atWindow('pointermove', { x: from.x + 10, y: from.y + 10 });
  atWindow('pointermove', to);
  atWindow('pointerup', to);
}

// A floating browser with the one tab the rail opened, as the app tells it back.
async function oneTab(options) {
  const page = await dashboard(options);
  page.tell(tabs());
  page.$('#open-browser').click();
  const [key] = opened(page.sent());
  page.tell(tabs(tab(key)));
  return { page, key };
}

test('Browser sits under Ask Claude in the rail, with B, and opens a floating tab to type into; Esc puts it away and B brings it back as it was', async () => {
  const page = await dashboard();
  const rail = page.$('#open-browser');
  const order = rail.parentNode.childNodes.filter((n) => n.nodeType === 1).map((n) => n.getAttribute('id'));
  assert.deepEqual(order.slice(order.indexOf('ask-claude'), order.indexOf('ask-claude') + 2), ['ask-claude', 'open-browser'], 'just under Ask Claude');
  assert.equal(rail.querySelector('kbd').textContent, 'B');
  page.tell(tabs());
  page.sent();
  page.fire(page.document.body, 'keydown', { key: 'B', shiftKey: true });
  const [key] = opened(page.sent());
  assert.match(key, /^b[a-z0-9]+$/);
  page.tell(tabs(tab(key)));
  const g = group(page);
  assert.equal(g.hidden, false);
  assert.ok(g.classList.contains('float'));
  assert.deepEqual(tabNames(g), ['New tab']);
  assert.equal(rail.getAttribute('aria-pressed'), 'true');
  assert.equal(page.document.activeElement === g.querySelector('.bw-address'), true, 'with nothing loaded, you type where to go');
  page.sent();
  at(g.querySelector('.bw-body'), { left: 600, top: 60, width: 700, height: 560 });
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent(), [['place', { x: 600, y: 60, width: 700, height: 560 }, key]]);
  page.tell(tabs(tab(key, { url: LOCAL, title: 'Orders' })));
  assert.deepEqual(tabNames(g), ['Orders']);
  page.fire(g.querySelector('.bw-address'), 'keydown', { key: 'Escape' });
  g.focus();
  page.fire(g, 'keydown', { key: 'Escape' });
  assert.equal(g.hidden, true);
  assert.equal(rail.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(page.sent(), [['place', null, key]], 'put away, not closed');
  rail.click();
  assert.equal(g.hidden, false);
  assert.deepEqual(page.sent(), [['place', { x: 600, y: 60, width: 700, height: 560 }, key]]);
  assert.deepEqual(page.errors, []);
});

test('+ opens another tab beside it, shown; a press picks a tab; × closes one; ⌘T opens a tab beside the one in use', async () => {
  const { page, key } = await oneTab();
  const g = group(page);
  g.querySelector('.dg-new').click();
  const [second] = opened(page.sent());
  assert.notEqual(second, key);
  page.tell(tabs(tab(key, { title: 'Orders', url: LOCAL }), tab(second)));
  assert.deepEqual(tabNames(g), ['Orders', 'New tab']);
  assert.deepEqual(selected(g), [false, true]);
  const panes = g.querySelectorAll('.bw');
  assert.deepEqual(panes.map((p) => p.hidden), [true, false], 'one tab shows at a time');
  const first = g.querySelectorAll('.dg-tab')[0];
  page.fire(first, 'pointerdown', { clientX: 10, clientY: 10 });
  page.window.fire({ type: 'pointerup', clientX: 10, clientY: 10 }, false);
  assert.deepEqual(selected(g), [true, false]);
  page.fire(page.document.body, 'keydown', { key: 't', metaKey: true });
  const [third] = opened(page.sent());
  page.tell(tabs(tab(key, { title: 'Orders', url: LOCAL }), tab(third), tab(second)));
  assert.deepEqual(selected(g), [false, true, false], 'beside the one in use');
  g.querySelectorAll('.dg-tab')[0].querySelector('.dg-x').click();
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'close'), [['close', key]]);
  page.tell(tabs(tab(third), tab(second)));
  assert.deepEqual(tabNames(g), ['New tab', 'New tab']);
  page.tell(tabs());
  assert.equal(page.$$('.dgroup').length, 0, 'the last tab closed, its group goes');
});

test('docked at the right it is a column the dashboard and the floating panels keep clear of, and it comes back docked', async () => {
  const storage = keep();
  const { page, key } = await oneTab({ storage });
  page.window.innerWidth = 1600;
  page.window.innerHeight = 900;
  toolIn(group(page), 'Dock it at the right').click();
  const g = group(page);
  assert.equal(g.parentNode.getAttribute('id'), 'dock-right');
  assert.ok(g.classList.contains('dcol') && !g.classList.contains('float'));
  assert.equal(g.style.width, '520px');
  assert.ok(page.document.body.classList.contains('dock-right'));
  assert.equal(page.run('dockReserved("right")'), 520);
  assert.equal(kept(storage).groups[0].at, 'right');
  page.run('openClaudePanel(true)');
  const claude = page.$('#claude-panel');
  assert.ok(parseFloat(claude.style.left) + parseFloat(claude.style.width) <= 1080, 'the Claude panel stays to its left');
  toolIn(g, 'Float it over the dashboard').click();
  assert.ok(group(page).classList.contains('float'));
  assert.equal(page.run('dockReserved("right")'), 0);
  toolIn(group(page), 'Dock it at the left, beside the side bar').click();
  assert.equal(group(page).parentNode.getAttribute('id'), 'dock-left');
  const again = await dashboard({ storage });
  again.tell(tabs(tab(key, { url: LOCAL })));
  assert.equal(group(again).parentNode.getAttribute('id'), 'dock-left', 'as it was left');
});

test('Claude docks as a column of its own, and three columns side by side: tabs dragged to an edge, a column\'s side, or another group\'s tabs', async () => {
  const storage = keep();
  const { page, key } = await oneTab({ storage });
  page.window.innerWidth = 1600;
  page.window.innerHeight = 900;
  page.run('openClaudePanel(true)');
  const claude = page.$('#claude-panel');
  claude.querySelectorAll('.cp-tools button').find((b) => b.getAttribute('title') === 'Dock it at the left, beside the side bar').click();
  const left = page.$('#dock-left .dgroup');
  assert.ok(left.querySelector('.dg-body').contains(claude), 'the Claude panel is the column\'s tab');
  assert.deepEqual(tabNames(left), ['Claude Code']);
  assert.ok(claude.classList.contains('docked') && !claude.classList.contains('float'));
  assert.equal(page.run('claudeHasFocus(byId("claude-panel"))'), false, 'Esc leaves it be');
  assert.ok(claude.querySelectorAll('.cp-tools button').some((b) => b.getAttribute('title') === 'Float it over the dashboard'), 'docked, its header floats it');
  assert.equal(claude.querySelectorAll('.cp-tools button').some((b) => /^Dock it/.test(b.getAttribute('title'))), false);
  const floating = page.$$('.dgroup.float')[0];
  drag(page, floating.querySelector('.dg-tab'), { x: 700, y: 80 }, { x: 1590, y: 400 });
  const right = page.$('#dock-right .dgroup');
  assert.deepEqual(tabNames(right), ['New tab'], 'let go at the right edge, it is a column there');
  assert.equal(page.$$('.dgroup.float').length, 0);
  right.querySelector('.dg-new').click();
  const [second] = opened(page.sent());
  page.tell(tabs(tab(key), tab(second, { title: 'Docs' })));
  at(right, { left: 1080, top: 0, width: 520, height: 900 });
  at(right.querySelector('.dg-head'), { left: 1080, top: 0, width: 520, height: 38 });
  drag(page, right.querySelectorAll('.dg-tab')[1], { x: 1200, y: 20 }, { x: 1100, y: 400 });
  const columns = page.$$('#dock-right .dgroup');
  assert.deepEqual(columns.map(tabNames), [['Docs'], ['New tab']], 'let go on a column\'s left side, it is a column to its left');
  assert.equal(page.$$('.dgroup.dcol').length, 3);
  assert.deepEqual(page.$$('.dgroup.dcol').map((c) => c.style.width), ['310px', '310px', '310px'], 'narrower, so the dashboard keeps room');
  assert.equal(page.run('dockReserved("left")') + page.run('dockReserved("right")'), 930);
  at(columns[1], { left: 1290, top: 0, width: 310, height: 900 });
  at(columns[1].querySelector('.dg-head'), { left: 1290, top: 0, width: 310, height: 38 });
  drag(page, left.querySelector('.dg-tab'), { x: 300, y: 20 }, { x: 1400, y: 20 });
  assert.deepEqual(page.$$('#dock-right .dgroup').map(tabNames), [['Docs'], ['New tab', 'Claude Code']], 'let go on its tabs, it joins them');
  assert.equal(page.$('#dock-left .dgroup'), null);
  assert.ok(page.$$('#dock-right .dgroup')[1].querySelector('.dg-body').contains(claude));
  assert.deepEqual(kept(storage).groups.map((g) => [g.at, g.tabs.length]), [['right', 1], ['right', 2]]);
  assert.deepEqual(page.errors, []);
});

test('Claude closed while docked opens where it was; dragged out onto the dashboard it floats again', async () => {
  const page = await dashboard();
  page.tell(tabs());
  page.run('openClaudePanel(true)');
  page.run('dockClaude("left")');
  page.run('closeClaudePanel()');
  assert.equal(page.$('#dock-left .dgroup'), null);
  assert.equal(page.$('#claude-panel').hidden, true);
  page.run('askClaude()');
  const left = page.$('#dock-left .dgroup');
  assert.ok(left.querySelector('.dg-body').contains(page.$('#claude-panel')), 'back in its column');
  assert.equal(page.$('#claude-panel').hidden, false);
  drag(page, left.querySelector('.dg-tab'), { x: 300, y: 20 }, { x: 1000, y: 300 });
  const claude = page.$('#claude-panel');
  assert.equal(claude.parentNode === page.document.body, true);
  assert.ok(claude.classList.contains('float') && !claude.classList.contains('docked'));
  assert.equal(page.$$('.dgroup').length, 0);
  page.run('closeClaudePanel()');
  page.run('askClaude()');
  assert.equal(page.$('#claude-panel').parentNode === page.document.body, true, 'floated, it opens floating');
});

test('each page hides while anything is in front of it, while it is not its group\'s tab, and while a tab is dragged', async () => {
  const { page, key } = await oneTab();
  const g = group(page);
  const body = g.querySelector('.bw-body');
  at(body, { left: 600, top: 60, width: 700, height: 560 });
  let front = null;
  page.document.elementFromPoint = (x, y) => (front && x > 1200 && y > 500 ? front : body);
  page.tell(tabs(tab(key, { url: LOCAL })));
  page.sent();
  front = page.$('#ask-claude');
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent(), [['place', null, key]], 'a corner is covered');
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent(), [], 'and it says so once');
  front = null;
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent(), [['place', { x: 600, y: 60, width: 700, height: 560 }, key]]);
  page.fire(g.querySelector('.dg-tab'), 'pointerdown', { clientX: 700, clientY: 80 });
  page.window.fire({ type: 'pointermove', clientX: 760, clientY: 120 }, false);
  assert.deepEqual(page.sent(), [['place', null, key]], 'hidden while a tab is dragged');
  assert.ok(page.$('.dock-ghost'));
  page.window.fire({ type: 'pointerup', clientX: 700, clientY: 90 }, false);
  assert.equal(page.$('.dock-ghost'), null);
  g.querySelector('.dg-new').click();
  assert.deepEqual(page.sent().filter(([verb, , k]) => verb === 'place' && k === key).at(-1), ['place', null, key], 'not its group\'s tab, it is hidden');
});

test('an open drawer or file comes in front of a floating browser, whose page hides until it closes', async () => {
  const { page, key } = await oneTab();
  const g = group(page);
  const body = g.querySelector('.bw-body');
  at(body, { left: 600, top: 60, width: 700, height: 560 });
  page.document.elementFromPoint = () => body;
  page.tell(tabs(tab(key, { url: LOCAL })));
  page.sent();
  assert.ok(g.classList.contains('float') && g.classList.contains('showing-browser'), 'the CSS drops it behind the drawer by this');
  page.document.body.classList.add('drawer-open');
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent(), [['place', null, key]]);
  page.document.body.classList.remove('drawer-open');
  page.document.body.classList.add('sheet-open');
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent(), [], 'still hidden under a file');
  page.document.body.classList.remove('sheet-open');
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent(), [['place', { x: 600, y: 60, width: 700, height: 560 }, key]]);
});

test('something over only part of a page, away from its corners and centre, hides it too', async () => {
  const { page, key } = await oneTab();
  const body = group(page).querySelector('.bw-body');
  at(body, { left: 600, top: 60, width: 700, height: 560 });
  const toast = page.$('#ask-claude');
  page.document.elementFromPoint = (x, y) => (x > 760 && x < 800 && y > 180 && y < 210 ? toast : body);
  page.tell(tabs(tab(key, { url: LOCAL })));
  page.run('browserPlaceAll()');
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'place').at(-1), ['place', null, key]);
});

test('a web link clicked in Claude Code opens in the browser tab last used, brought into view; with the browsers put away it goes to your browser', async () => {
  const { page, key } = await oneTab();
  page.run('openClaudePanel(true)');
  await page.settle(20);
  const term = page.kit.terms.at(-1);
  page.sent();
  term.follow({}, 'http://localhost:3000/orders');
  assert.deepEqual(page.sent().filter(([verb]) => verb === 'go'), [['go', 'http://localhost:3000/orders', key]]);
  assert.equal(group(page).classList.contains('float-back'), false, 'in front');
  assert.equal(page.$('#claude-panel').classList.contains('float-back'), true);
  page.run('dockHideBrowsers()');
  term.follow({}, 'http://localhost:3000/orders');
  await page.settle(10);
  assert.deepEqual(page.posts.filter(([path]) => path === '/api/open'), [['/api/open', { url: 'http://localhost:3000/orders' }]]);
});

test('a page\'s link to a new tab opens beside it in its group, shown', async () => {
  const { page, key } = await oneTab();
  page.run('dockMoveGroup(dock.groups[0].id, { kind: "column", at: "right", index: 0 })');
  group(page).querySelector('.dg-new').click();
  const [other] = opened(page.sent());
  page.tell(tabs(tab(key, { title: 'Orders' }), tab(other, { title: 'Other' })));
  page.run(`dockPick(${JSON.stringify(key)})`);
  page.tell(tabs(tab(key, { title: 'Orders' }), tab(other, { title: 'Other' }), tab('t1', { title: 'Docs', opener: key })));
  assert.deepEqual(tabNames(group(page)), ['Orders', 'Docs', 'Other']);
  assert.deepEqual(selected(group(page)), [false, true, false]);
});

test('the browser an older version kept, floating or pinned to the right, comes back as it was', async () => {
  const pinnedBefore = keep();
  pinnedBefore.setItem('cc.browser.panel', JSON.stringify({ pinned: true, w: 640 }));
  const page = await dashboard({ storage: pinnedBefore });
  page.window.innerWidth = 1800;
  page.tell(tabs(tab('b0', { url: LOCAL })));
  assert.equal(group(page).parentNode.getAttribute('id'), 'dock-right');
  assert.equal(group(page).style.width, '640px');
  const floatedBefore = keep();
  floatedBefore.setItem('cc.browser.panel', JSON.stringify({ x: 100, y: 120, w: 700, h: 500 }));
  const floated = await dashboard({ storage: floatedBefore });
  floated.tell(tabs(tab('b0', { url: LOCAL })));
  assert.ok(group(floated).classList.contains('float'));
  assert.deepEqual([group(floated).style.left, group(floated).style.top], ['100px', '120px']);
});
