// A browser for what you are working on, a dev server, a preview or an MR. On the dashboard it is tabs, opened from the rail like
// Ask Claude, that the dock floats or lines up in columns; in the Claude Code window it is one pinned beside the terminal.
// The page is the app's own view laid over a pane's body: this draws the pane and tells the app where its body is, or that it is hidden.
const BROWSER_MIN = 320;
const BROWSER_TERMINAL_MIN = 360;
const BROWSER_CHECK_MS = 200;
const BROWSER_COVER_GRID = 5;
// The Claude Code window's one browser, beside the terminal.
const claudeBrowser = {
  state: null, split: null, pane: null, body: null, note: null, address: null, back: null, forward: null, reload: null,
  dragging: false, placed: undefined, listening: false,
};
// The dashboard's tabs, by key, each with a pane of its own; the one last used is where links from Claude Code go.
const browserTabs = { tabs: new Map(), last: null, timer: null, made: 0 };

function browserHere() {
  return Boolean(window.ccBrowser) && !slot('meetingWindowOnly');
}

// In the Claude Code window, beside the terminal, rather than on the dashboard.
function browserBeside() {
  return slot('terminalWindowOnly') === true;
}

function browserOpen() {
  if (browserBeside()) return Boolean(claudeBrowser.state?.open);
  return browserTabs.tabs.size > 0;
}

// The Claude Code window's toolbar pins it beside the terminal, as it was left, across restarts.
function browserTool() {
  if (!browserHere() || !browserBeside()) return null;
  const open = browserOpen();
  const title = open ? 'Unpin the browser' : 'Pin a browser to the right of Claude Code';
  return el('button', { type: 'button', class: 'icon-only', id: 'browser-toggle', title, 'aria-label': title, 'aria-pressed': String(open), onclick: () => (open ? ccBrowser.close() : ccBrowser.open()) }, icon('globe'));
}

// To the app, for the pane given: the Claude Code window's goes by no key, a dashboard tab by its own.
function browserSay(t, verb, ...args) {
  return t.key ? ccBrowser[verb](...args, t.key) : ccBrowser[verb](...args);
}

function browserButton(title, iconName, onclick, extra = {}) {
  return el('button', { type: 'button', class: 'icon-only', title, 'aria-label': title, onclick, ...extra }, icon(iconName));
}

// A pane: its toolbar and the body the page is laid over. No key is the Claude Code window's; a tab's key is the dashboard's.
function browserPaneFor(t, closable) {
  t.back = browserButton('Back', 'chevron-left', () => browserSay(t, 'run', 'back'));
  t.forward = browserButton('Forward', 'chevron', () => browserSay(t, 'run', 'forward'));
  t.reload = browserButton('Reload', 'refresh', () => browserSay(t, 'run', t.state?.loading ? 'stop' : 'reload'));
  t.address = el('input', { type: 'text', class: 'bw-address', spellcheck: 'false', autocomplete: 'off', placeholder: 'localhost:3000, a link, or a search', 'aria-label': 'Address', onkeydown: (e) => browserAddressKey(e, t), onfocus: (e) => { browserUsed(t); e.target.select?.(); } });
  t.note = el('div', { class: 'bw-note' });
  t.body = el('div', { class: 'bw-body' }, t.note);
  t.pane = el('section', { class: 'bw', 'aria-label': 'Browser', hidden: closable },
    el('div', { class: 'bw-bar' }, t.back, t.forward, t.reload, t.address,
      browserButton('Open in your browser', 'external', () => browserSay(t, 'run', 'outside')),
      closable ? browserButton('Unpin the browser', 'x', () => ccBrowser.close()) : null),
    t.body);
  if (t.key) t.pane.dataset.tab = t.key;
  else t.pane.id = 'claude-browser';
  return t.pane;
}

// Beside Claude Code in its window: the terminal, a divider, then the pane.
function browserParts() {
  if (!browserHere() || !browserBeside()) return [];
  const b = claudeBrowser;
  browserPaneFor(b, true);
  b.split = el('div', { class: 'bw-split', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Drag to size the browser', hidden: true, onpointerdown: browserDrag });
  browserListen();
  return [b.split, b.pane];
}

function browserListen() {
  const b = claudeBrowser;
  if (b.listening) return;
  b.listening = true;
  document.addEventListener('keydown', browserKey);
  if (!browserBeside()) return ccBrowser.onState(browserTabsState);
  new ResizeObserver(browserPlace).observe(b.body);
  window.addEventListener('resize', browserPlace);
  ccBrowser.onState((state) => {
    b.state = state;
    browserPaintBeside(state);
    browserPaintPane(b);
    browserPlace();
  });
}

// On the dashboard: Browser in the rail, and the tabs, which the dock lays out.
function renderBrowserPanel() {
  if (!browserHere() || browserBeside()) return;
  browserListen();
  browserRail();
}

function browserRail() {
  const after = byId('ask-claude') ?? byId('jump');
  let button = byId('open-browser');
  if (!button && after) {
    button = el('button', { type: 'button', id: 'open-browser', class: 'jump open-browser', title: 'A browser for what you are working on: a dev server, a preview, an MR', onclick: () => toggleBrowser() },
      icon('globe'), el('span', { class: 'jump-label' }, 'Browser'), el('span', { class: 'caps' }, el('kbd', {}, 'B')));
    after.after(button);
  }
  button?.setAttribute('aria-pressed', String(Boolean(slot('dockBrowsersShown'))));
}

// The rail's Browser and B open a browser if there is none, and otherwise show, bring forward or put away the floating ones.
function toggleBrowser() {
  if (!browserTabs.tabs.size) return browserNewTab();
  slot('dockToggleBrowsers');
}

// A new tab, in the group given, or wherever browsers float.
function browserNewTab(group = null, url = '') {
  browserTabs.made += 1;
  const key = 'b' + Date.now().toString(36) + browserTabs.made.toString(36);
  slot('dockAdd', key, group);
  ccBrowser.open(key);
  if (url) ccBrowser.go(url, key);
  return key;
}

function browserCloseTab(key) {
  ccBrowser.close(key);
}

// Esc in a floating browser puts the floating ones away; a docked one stays where it is.
function browserClose() {
  const had = document.activeElement?.closest?.('.dgroup');
  slot('dockHideBrowsers');
  if (had) slot('layerHome')?.focus({ preventScroll: true });
}

function browserHasFocus(target) {
  return !browserBeside() && Boolean(target?.closest?.('.dgroup.float')) && !target.closest('#claude-panel');
}

// What the app says about the dashboard's tabs: new ones get a pane and a place, gone ones go.
function browserTabsState(state) {
  const tabs = browserTabs.tabs;
  const now = new Map((state?.tabs ?? []).map((s) => [s.key, s]));
  for (const [key, t] of tabs) if (!now.has(key)) {
    t.pane.remove();
    tabs.delete(key);
    if (browserTabs.last === key) browserTabs.last = null;
  }
  const fresh = [];
  for (const [key, s] of now) {
    let t = tabs.get(key);
    if (!t) {
      t = { key, state: s, placed: undefined };
      browserPaneFor(t, false);
      t.pane.addEventListener('pointerdown', () => browserUsed(t), true);
      tabs.set(key, t);
      fresh.push(t);
    }
    t.state = s;
  }
  slot('dockSync', [...now.keys()], Object.fromEntries(fresh.map((t) => [t.key, t.state.opener ?? null])));
  for (const t of tabs.values()) browserPaintPane(t);
  for (const t of fresh) if (!t.state.url && !t.state.opener && slot('dockShows', t.key)) t.address.focus();
  browserRail();
  browserPlaceAll();
}

function browserLast() {
  return browserTabs.last;
}

function browserUsed(t) {
  if (t.key) browserTabs.last = t.key;
}

// What the dock shows for a tab.
function browserTab(key) {
  const t = browserTabs.tabs.get(key);
  if (!t) return null;
  const s = t.state;
  return { node: t.pane, title: s.title || browserHost(s.url) || 'New tab', loading: Boolean(s.loading), url: s.url };
}

function browserHost(url) {
  try {
    return url ? new URL(url).host : '';
  } catch {
    return '';
  }
}

function browserAddressKey(e, t) {
  if (e.key === 'Enter') {
    e.preventDefault();
    browserSay(t, 'go', e.target.value);
    e.target.blur();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.target.value = t.state?.url ?? '';
    e.target.blur();
  }
}

// ⌘L, as in any browser, for the address of the one in use; on the dashboard ⌘T opens a new tab beside it.
function browserKey(e) {
  if (!e.metaKey) return;
  if (e.key === 't' && !browserBeside() && browserHere() && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    return browserNewTab(slot('dockGroupOf', browserTabs.last) ?? null);
  }
  if (e.key !== 'l' || !browserOpen()) return;
  const t = browserBeside() ? claudeBrowser : browserInUse();
  if (!t) return;
  e.preventDefault();
  slot('dockReveal', t.key);
  t.address.focus();
}

// The tab last used, if it is in view, or else any that is.
function browserInUse() {
  const shown = [...browserTabs.tabs.values()].filter((t) => slot('dockShows', t.key));
  return shown.find((t) => t.key === browserTabs.last) ?? shown[0] ?? null;
}

function browserPaintPane(t) {
  const s = t.state;
  if (!t.pane || !s) return;
  t.back.disabled = !s.canGoBack;
  t.forward.disabled = !s.canGoForward;
  const reload = s.loading ? 'Stop' : 'Reload';
  for (const name of ['title', 'aria-label']) t.reload.setAttribute(name, reload);
  t.reload.replaceChildren(icon(s.loading ? 'x' : 'refresh'));
  if (document.activeElement !== t.address) t.address.value = s.url ?? '';
  t.note.replaceChildren(...browserNote(s, t));
}

function browserPaintBeside(s) {
  const b = claudeBrowser;
  b.pane.hidden = !s.open;
  b.split.hidden = !s.open;
  document.body.classList.toggle('browsing', s.open);
  if (!b.dragging) b.pane.style.width = s.width + 'px';
  slot('renderClaudeCode');
}

// What shows where the page would be: how to start, or why it did not load.
function browserNote(s, t) {
  if (s.error) return [el('p', {}, s.error), s.url ? el('button', { type: 'button', onclick: () => browserSay(t, 'run', 'reload') }, icon('refresh'), 'Try again') : null];
  if (s.url) return [];
  const links = browserBeside() ? 'While the browser is pinned, the links you click in Claude Code open here.' : 'While a browser is open, the links you click in Claude Code open in it.';
  return [el('p', {}, 'Type an address above, such as localhost:3000. ' + links)];
}

// The pages sit over the dashboard, so each hides while anything is in front of it, and shows again once nothing is.
function browserWatch() {
  const any = [...browserTabs.tabs.keys()].some((key) => slot('dockShows', key));
  if (any && !browserTabs.timer) browserTabs.timer = setInterval(browserPlaceAll, BROWSER_CHECK_MS);
  if (!any && browserTabs.timer) {
    clearInterval(browserTabs.timer);
    browserTabs.timer = null;
  }
}

// An open drawer or file dims the dashboard and comes in front of every browser, floating ones too, since a page cannot be drawn under it.
function browserOverlaid() {
  return ['drawer-open', 'sheet-open'].some((name) => document.body.classList.contains(name));
}

// Across a grid rather than at the corners, so a menu, toast or tip over part of the page hides it as well.
function browserCovered(body) {
  if (body.closest?.('.moving')) return true;
  if (typeof document.elementFromPoint !== 'function') return false;
  const r = body.getBoundingClientRect();
  const inset = 3;
  const steps = BROWSER_COVER_GRID - 1;
  for (let i = 0; i <= steps; i += 1) for (let j = 0; j <= steps; j += 1) {
    const x = r.left + inset + ((r.width - 2 * inset) * i) / steps;
    const y = r.top + inset + ((r.height - 2 * inset) * j) / steps;
    const hit = document.elementFromPoint(x, y);
    if (hit && !body.contains(hit)) return true;
  }
  return false;
}

// Each tab's page goes where its body is, or nowhere while it is not in view, covered, or a tab or a divider is being dragged.
function browserPlaceAll() {
  const dragging = Boolean(slot('dockDragging'));
  const overlaid = browserOverlaid();
  for (const t of browserTabs.tabs.values()) {
    const hidden = dragging || overlaid || !slot('dockShows', t.key) || browserCovered(t.body);
    browserSend(t, hidden ? null : t.body.getBoundingClientRect());
  }
  browserWatch();
}

function browserSend(t, r) {
  const rect = r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
  const key = JSON.stringify(rect);
  if (key === t.placed) return;
  t.placed = key;
  browserSay(t, 'place', rect);
}

// Beside Claude Code: none while it is unpinned or its divider is dragged, so the page keeps the pointer as it crosses where the view was.
function browserPlace() {
  const b = claudeBrowser;
  if (!browserBeside()) return browserPlaceAll();
  if (!b.body || !browserOpen()) {
    b.placed = undefined;
    return;
  }
  browserSend(b, b.dragging ? null : b.body.getBoundingClientRect());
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

// While a browser is out, a web link clicked in Claude Code opens in the one last used, brought in front, rather than in your browser.
function browserTake(uri) {
  if (!browserHere() || !browserOpen() || !/^https?:\/\//i.test(uri)) return false;
  if (browserBeside()) {
    ccBrowser.go(uri);
    return true;
  }
  const key = [browserTabs.last, ...browserTabs.tabs.keys()].find((k) => browserTabs.tabs.has(k) && slot('dockGroupShown', k));
  if (!key) return false;
  ccBrowser.go(uri, key);
  slot('dockReveal', key);
  return true;
}
