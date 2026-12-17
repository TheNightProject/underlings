// A browser pinned to the right of Claude Code in its window, for what you are working on: a dev server, a preview, an MR.
// The page is the app's own view laid over the pane's body: this draws the pane and tells the app where its body is.
const BROWSER_MIN = 320;
const BROWSER_TERMINAL_MIN = 360;
const claudeBrowser = { state: null, split: null, pane: null, body: null, note: null, address: null, back: null, forward: null, reload: null, dragging: false };

function browserHere() {
  return slot('terminalWindowOnly') === true && Boolean(window.ccBrowser);
}

function browserOpen() {
  return Boolean(claudeBrowser.state?.open);
}

// It stays pinned as it was left, across restarts, until it is unpinned here.
function browserTool() {
  if (!browserHere()) return null;
  const open = browserOpen();
  const title = open ? 'Unpin the browser' : 'Pin a browser to the right of Claude Code';
  return el('button', { type: 'button', class: 'icon-only', id: 'browser-toggle', title, 'aria-label': title, 'aria-pressed': String(open), onclick: () => (open ? ccBrowser.close() : ccBrowser.open()) }, icon('globe'));
}

function browserButton(title, iconName, onclick) {
  return el('button', { type: 'button', class: 'icon-only', title, 'aria-label': title, onclick }, icon(iconName));
}

function browserParts() {
  if (!browserHere()) return [];
  const b = claudeBrowser;
  b.back = browserButton('Back', 'chevron-left', () => ccBrowser.run('back'));
  b.forward = browserButton('Forward', 'chevron', () => ccBrowser.run('forward'));
  b.reload = browserButton('Reload', 'refresh', () => ccBrowser.run(b.state?.loading ? 'stop' : 'reload'));
  b.address = el('input', { type: 'text', class: 'bw-address', spellcheck: 'false', autocomplete: 'off', placeholder: 'localhost:3000, a link, or a search', 'aria-label': 'Address', onkeydown: browserAddressKey, onfocus: (e) => e.target.select?.() });
  b.note = el('div', { class: 'bw-note' });
  b.body = el('div', { class: 'bw-body' }, b.note);
  b.pane = el('section', { class: 'bw', id: 'claude-browser', 'aria-label': 'Browser', hidden: true },
    el('div', { class: 'bw-bar' }, b.back, b.forward, b.reload, b.address,
      browserButton('Open in your browser', 'external', () => ccBrowser.run('outside')),
      browserButton('Unpin the browser', 'x', () => ccBrowser.close())),
    b.body);
  b.split = el('div', { class: 'bw-split', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Drag to size the browser', hidden: true, onpointerdown: browserDrag });
  new ResizeObserver(browserPlace).observe(b.body);
  window.addEventListener('resize', browserPlace);
  document.addEventListener('keydown', browserKey);
  ccBrowser.onState((state) => {
    b.state = state;
    browserPaint();
  });
  return [b.split, b.pane];
}

function browserAddressKey(e) {
  if (e.key === 'Enter') {
    e.preventDefault();
    ccBrowser.go(e.target.value);
    e.target.blur();
  } else if (e.key === 'Escape') {
    e.target.value = claudeBrowser.state?.url ?? '';
    e.target.blur();
  }
}

// ⌘L, as in any browser, for its address while it is pinned.
function browserKey(e) {
  if (!browserOpen() || !e.metaKey || e.key !== 'l') return;
  e.preventDefault();
  claudeBrowser.address.focus();
}

function browserPaint() {
  const b = claudeBrowser;
  const s = b.state;
  if (!b.pane || !s) return;
  b.pane.hidden = !s.open;
  b.split.hidden = !s.open;
  document.body.classList.toggle('browsing', s.open);
  if (!b.dragging) b.pane.style.width = s.width + 'px';
  b.back.disabled = !s.canGoBack;
  b.forward.disabled = !s.canGoForward;
  const reload = s.loading ? 'Stop' : 'Reload';
  for (const name of ['title', 'aria-label']) b.reload.setAttribute(name, reload);
  b.reload.replaceChildren(icon(s.loading ? 'x' : 'refresh'));
  if (document.activeElement !== b.address) b.address.value = s.url ?? '';
  b.note.replaceChildren(...browserNote(s));
  slot('renderClaudeCode');
  browserPlace();
}

// What shows where the page would be: how to start, or why it did not load.
function browserNote(s) {
  if (s.error) return [el('p', {}, s.error), s.url ? el('button', { type: 'button', onclick: () => ccBrowser.run('reload') }, icon('refresh'), 'Try again') : null];
  if (!s.url) return [el('p', {}, 'Type an address above, such as localhost:3000. While the browser is pinned, the links you click in Claude Code open here.')];
  return [];
}

// None while the divider is dragged, so the page keeps the pointer as it crosses where the view was.
function browserPlace() {
  const b = claudeBrowser;
  if (!b.body || !browserOpen()) return;
  if (b.dragging) return ccBrowser.place(null);
  const r = b.body.getBoundingClientRect();
  ccBrowser.place({ x: r.left, y: r.top, width: r.width, height: r.height });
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

// While it is pinned, a web link clicked in Claude Code opens beside it rather than in your browser.
function browserTake(uri) {
  if (!browserHere() || !browserOpen() || !/^https?:\/\//i.test(uri)) return false;
  ccBrowser.go(uri);
  return true;
}
