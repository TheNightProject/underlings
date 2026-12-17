// A browser for what you are working on, a dev server, a preview or an MR. On the dashboard it is a panel of its own, opened
// from the rail like Ask Claude, that floats or pins to the right; in the Claude Code window it is pinned beside the terminal.
// The page is the app's own view laid over the pane's body: this draws the pane and tells the app where its body is, or that it is hidden.
const BROWSER_MIN = 320;
const BROWSER_TERMINAL_MIN = 360;
const BROWSER_STORE = 'cc.browser.panel';
const BROWSER_FLOAT_MIN = { w: 360, h: 320 };
const BROWSER_FLOAT_SIZE = { w: 760, h: 640 };
const BROWSER_LEAVE = 360;
const BROWSER_CHECK_MS = 200;
const claudeBrowser = {
  state: null, host: null, split: null, pane: null, body: null, note: null, address: null, back: null, forward: null, reload: null, pin: null, page: null,
  dragging: false, placed: undefined, timer: null, place: null, listening: false,
};

function browserHere() {
  return Boolean(window.ccBrowser) && !slot('meetingWindowOnly');
}

// In the Claude Code window, beside the terminal, rather than on the dashboard.
function browserBeside() {
  return slot('terminalWindowOnly') === true;
}

function browserOpen() {
  return Boolean(claudeBrowser.state?.open);
}

// The Claude Code window's toolbar pins it beside the terminal, as it was left, across restarts.
function browserTool() {
  if (!browserHere() || !browserBeside()) return null;
  const open = browserOpen();
  const title = open ? 'Unpin the browser' : 'Pin a browser to the right of Claude Code';
  return el('button', { type: 'button', class: 'icon-only', id: 'browser-toggle', title, 'aria-label': title, 'aria-pressed': String(open), onclick: () => (open ? ccBrowser.close() : ccBrowser.open()) }, icon('globe'));
}

function browserButton(title, iconName, onclick, extra = {}) {
  return el('button', { type: 'button', class: 'icon-only', title, 'aria-label': title, onclick, ...extra }, icon(iconName));
}

function browserPane(closable) {
  const b = claudeBrowser;
  b.back = browserButton('Back', 'chevron-left', () => ccBrowser.run('back'));
  b.forward = browserButton('Forward', 'chevron', () => ccBrowser.run('forward'));
  b.reload = browserButton('Reload', 'refresh', () => ccBrowser.run(b.state?.loading ? 'stop' : 'reload'));
  b.address = el('input', { type: 'text', class: 'bw-address', spellcheck: 'false', autocomplete: 'off', placeholder: 'localhost:3000, a link, or a search', 'aria-label': 'Address', onkeydown: browserAddressKey, onfocus: (e) => e.target.select?.() });
  b.note = el('div', { class: 'bw-note' });
  b.body = el('div', { class: 'bw-body' }, b.note);
  b.pane = el('section', { class: 'bw', id: 'claude-browser', 'aria-label': 'Browser', hidden: closable },
    el('div', { class: 'bw-bar' }, b.back, b.forward, b.reload, b.address,
      browserButton('Open in your browser', 'external', () => ccBrowser.run('outside')),
      closable ? browserButton('Unpin the browser', 'x', () => ccBrowser.close()) : null),
    b.body);
  return b.pane;
}

// Beside Claude Code in its window: the terminal, a divider, then the pane.
function browserParts() {
  if (!browserHere() || !browserBeside()) return [];
  const b = claudeBrowser;
  browserPane(true);
  b.split = el('div', { class: 'bw-split', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Drag to size the browser', hidden: true, onpointerdown: browserDrag });
  browserListen();
  return [b.split, b.pane];
}

function browserListen() {
  const b = claudeBrowser;
  if (b.listening) return;
  b.listening = true;
  new ResizeObserver(browserPlace).observe(b.body);
  window.addEventListener('resize', () => {
    if (b.host && browserOpen()) browserFit();
    browserPlace();
  });
  document.addEventListener('keydown', browserKey);
  ccBrowser.onState((state) => {
    const was = browserOpen();
    b.state = state;
    browserPaint(was);
  });
}

// On the dashboard: its own panel, which floats like the Claude panel or pins to the right with the dashboard beside it.
function renderBrowserPanel() {
  if (!browserHere() || browserBeside()) return;
  browserFloat();
  browserRail();
  browserPaint(browserOpen());
}

function browserFloat() {
  const b = claudeBrowser;
  if (b.host) return b.host;
  b.place ??= floatLoad(BROWSER_STORE);
  b.pin = browserButton('Pin to the right', 'map-pin', browserPinToggle, { id: 'browser-pin' });
  b.page = el('span', { class: 'bp-page' });
  b.host = el('section', { id: 'browser-panel', class: 'bpanel float', role: 'dialog', 'aria-label': 'Browser', tabindex: '-1', hidden: true },
    el('header', { class: 'cp-head bp-head', onpointerdown: (e) => browserMove(e, 'move') },
      el('div', { class: 'cp-title' }, el('span', { class: 'cp-badge' }, icon('globe')), el('b', {}, 'Browser'), b.page),
      el('div', { class: 'cp-tools' }, b.pin, browserButton('Close', 'x', browserClose))),
    browserPane(false),
    el('div', { class: 'bp-edge', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Drag to size the browser', onpointerdown: browserEdgeDrag }),
    el('div', { class: 'float-grip', 'aria-hidden': 'true', onpointerdown: (e) => browserMove(e, 'size') }));
  floatFrontOnUse(b.host);
  document.body.append(b.host);
  browserListen();
  return b.host;
}

function browserRail() {
  const after = byId('ask-claude') ?? byId('jump');
  let button = byId('open-browser');
  if (!button && after) {
    button = el('button', { type: 'button', id: 'open-browser', class: 'jump open-browser', title: 'A browser for what you are working on: a dev server, a preview, an MR', onclick: toggleBrowser },
      icon('globe'), el('span', { class: 'jump-label' }, 'Browser'), el('span', { class: 'caps' }, el('kbd', {}, 'B')));
    after.after(button);
  }
  button?.setAttribute('aria-pressed', String(browserOpen()));
}

// The rail's Browser and B open it, bring it in front of whatever covers it, or close it.
function toggleBrowser() {
  const b = claudeBrowser;
  if (!browserOpen()) return ccBrowser.open();
  if (b.host && browserCovered()) {
    floatFront(b.host);
    return browserPlace();
  }
  browserClose();
}

function browserClose() {
  const had = claudeBrowser.host?.contains(document.activeElement);
  ccBrowser.close();
  if (had) slot('layerHome')?.focus({ preventScroll: true });
}

function browserHasFocus(target) {
  return browserOpen() && !browserBeside() && Boolean(target?.closest?.('#browser-panel'));
}

const browserPinned = () => Boolean(claudeBrowser.place?.pinned) && !floatNarrow();
const browserPinnedWidth = (w) => Math.round(floatClamp(Number(w) || BROWSER_FLOAT_SIZE.w, BROWSER_MIN, Math.max(BROWSER_MIN, (window.innerWidth || 1400) - BROWSER_LEAVE)));

// What a pinned browser takes from the right of the window, which the dashboard and the other panels keep clear of.
function browserReserved() {
  return browserOpen() && !browserBeside() && browserPinned() ? browserPinnedWidth(claudeBrowser.place.w) : 0;
}

function browserFit() {
  const { host, place } = claudeBrowser;
  const pinned = browserPinned();
  host.classList.toggle('pinned', pinned);
  const taken = browserReserved();
  document.body.classList.toggle('browser-pinned', taken > 0);
  document.body.style.setProperty?.('--browser-pinned', taken + 'px');
  if (!pinned) return floatFit(host, place, { min: BROWSER_FLOAT_MIN, size: BROWSER_FLOAT_SIZE });
  const w = browserPinnedWidth(place.w);
  Object.assign(host.style, { left: (window.innerWidth || 1400) - w + 'px', top: '0px', width: w + 'px', height: (window.innerHeight || 900) + 'px' });
}

function browserSave() {
  floatSave(BROWSER_STORE, claudeBrowser.place);
}

// The others make room for it, or have it back.
function browserMakeRoom() {
  browserFit();
  slot('renderClaudePanel');
  browserPlace();
}

function browserPinToggle() {
  const b = claudeBrowser;
  b.place = { ...b.place, pinned: !b.place.pinned };
  browserSave();
  browserPaint(true);
  browserMakeRoom();
}

// Moving it unpins it; sizing a floating one is the grip, and a pinned one its left edge.
function browserMove(e, how) {
  const b = claudeBrowser;
  if (how === 'size' && browserPinned()) return;
  floatDrag(e, how, b.host, (rect, done) => {
    const unpinned = Boolean(rect) && how === 'move' && Boolean(b.place.pinned);
    if (rect) b.place = { ...b.place, ...rect, pinned: unpinned ? false : b.place.pinned };
    if (done) browserSave();
    if (unpinned) browserPaint(true);
    if (unpinned || done) return browserMakeRoom();
    browserFit();
  });
}

function browserEdgeDrag(e) {
  const b = claudeBrowser;
  if (!browserPinned()) return;
  e.preventDefault();
  b.dragging = true;
  browserPlace();
  const move = (m) => {
    b.place = { ...b.place, w: browserPinnedWidth((window.innerWidth || 1400) - m.clientX) };
    browserFit();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    b.dragging = false;
    browserSave();
    browserMakeRoom();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function browserAddressKey(e) {
  if (e.key === 'Enter') {
    e.preventDefault();
    ccBrowser.go(e.target.value);
    e.target.blur();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.target.value = claudeBrowser.state?.url ?? '';
    e.target.blur();
  }
}

// ⌘L, as in any browser, for its address while it is open.
function browserKey(e) {
  if (!browserOpen() || !e.metaKey || e.key !== 'l') return;
  e.preventDefault();
  if (claudeBrowser.host) floatFront(claudeBrowser.host);
  claudeBrowser.address.focus();
}

function browserPaint(was) {
  const b = claudeBrowser;
  const s = b.state;
  if (!b.pane || !s) return;
  if (b.host) browserPaintFloat(s, was);
  else browserPaintBeside(s);
  b.back.disabled = !s.canGoBack;
  b.forward.disabled = !s.canGoForward;
  const reload = s.loading ? 'Stop' : 'Reload';
  for (const name of ['title', 'aria-label']) b.reload.setAttribute(name, reload);
  b.reload.replaceChildren(icon(s.loading ? 'x' : 'refresh'));
  if (document.activeElement !== b.address) b.address.value = s.url ?? '';
  b.note.replaceChildren(...browserNote(s));
  browserWatch(s.open);
  browserPlace();
}

function browserPaintBeside(s) {
  const b = claudeBrowser;
  b.pane.hidden = !s.open;
  b.split.hidden = !s.open;
  document.body.classList.toggle('browsing', s.open);
  if (!b.dragging) b.pane.style.width = s.width + 'px';
  slot('renderClaudeCode');
}

function browserPaintFloat(s, was) {
  const b = claudeBrowser;
  b.host.hidden = !s.open;
  b.page.textContent = s.title || '';
  const pinned = Boolean(b.place.pinned);
  for (const name of ['title', 'aria-label']) b.pin.setAttribute(name, pinned ? 'Unpin it from the right' : 'Pin to the right');
  b.pin.setAttribute('aria-pressed', String(pinned));
  byId('open-browser')?.setAttribute('aria-pressed', String(s.open));
  if (s.open) browserFit();
  else {
    document.body.classList.remove('browser-pinned');
    b.host.classList.remove('pinned');
  }
  if (s.open === was) return;
  slot('renderClaudePanel');
  if (!s.open) return;
  floatFront(b.host);
  if (!s.url) b.address.focus();
}

// What shows where the page would be: how to start, or why it did not load.
function browserNote(s) {
  if (s.error) return [el('p', {}, s.error), s.url ? el('button', { type: 'button', onclick: () => ccBrowser.run('reload') }, icon('refresh'), 'Try again') : null];
  if (s.url) return [];
  const links = browserBeside() ? 'While the browser is pinned, the links you click in Claude Code open here.' : 'While it is open, the links you click in Claude Code open here.';
  return [el('p', {}, 'Type an address above, such as localhost:3000. ' + links)];
}

// The page sits over the dashboard, so it hides while anything is in front of it, and shows again once nothing is.
function browserWatch(open) {
  const b = claudeBrowser;
  if (open && b.host && !b.timer) b.timer = setInterval(browserPlace, BROWSER_CHECK_MS);
  if (!open && b.timer) {
    clearInterval(b.timer);
    b.timer = null;
  }
}

function browserCovered() {
  const { body, host } = claudeBrowser;
  if (host?.classList.contains('moving')) return true;
  if (typeof document.elementFromPoint !== 'function') return false;
  const r = body.getBoundingClientRect();
  const inset = 3;
  const points = [[r.left + inset, r.top + inset], [r.right - inset, r.top + inset], [r.left + inset, r.bottom - inset], [r.right - inset, r.bottom - inset], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]];
  return points.some(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    return Boolean(hit) && !body.contains(hit);
  });
}

// None while it is hidden, covered or being dragged, so the page keeps the pointer as it crosses where the view was.
function browserPlace() {
  const b = claudeBrowser;
  if (!b.body || !browserOpen()) {
    b.placed = undefined;
    return;
  }
  const hidden = b.dragging || (b.host && (b.host.hidden || browserCovered()));
  const r = hidden ? null : b.body.getBoundingClientRect();
  const rect = r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
  const key = JSON.stringify(rect);
  if (key === b.placed) return;
  b.placed = key;
  ccBrowser.place(rect);
}

const browserWidth = (want, total) => Math.round(Math.max(BROWSER_MIN, Math.min(total - BROWSER_TERMINAL_MIN, want)));

function browserDrag(e) {
  const b = claudeBrowser;
  e.preventDefault();
  b.dragging = true;
  browserPlace();
  const row = b.pane.parentElement.getBoundingClientRect();
  const move = (m) => { b.pane.style.width = browserWidth(row.right - m.clientX, row.width) + 'px'; };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    b.dragging = false;
    ccBrowser.width(b.pane.getBoundingClientRect().width);
    browserPlace();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// While it is open, a web link clicked in Claude Code opens in it, brought in front, rather than in your browser.
function browserTake(uri) {
  if (!browserHere() || !browserOpen() || !/^https?:\/\//i.test(uri)) return false;
  ccBrowser.go(uri);
  if (claudeBrowser.host) floatFront(claudeBrowser.host);
  return true;
}
