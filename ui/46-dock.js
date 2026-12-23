// The dock: Claude and the browser's tabs, in groups that float over the dashboard or stand as columns at its left, beside the
// side bar, or at its right, as many as fit. A group shows one tab at a time. Drag a tab onto another group's tabs to join it,
// to an edge or a column's side for a column of its own, or onto the dashboard to float it; drag a group by its header the same way.
const DOCK_STORE = 'cc.dock';
const DOCK_RAIL = 248;
const DOCK_COLUMN = { min: 300, size: 520 };
const DOCK_LEAVE = 420;
const DOCK_EDGE = 64;
const DOCK_HINT = 280;
const DOCK_FLOAT_MIN = { w: 360, h: 320 };
const DOCK_FLOAT_SIZE = { w: 760, h: 640 };
const DOCK_START = 5;
const DOCK_PENDING_MS = 3000;
const CLAUDE_TAB = 'claude';
const dock = {
  groups: [], hidden: false, claudeWas: null, lastFloat: null, legacy: null, loaded: false, made: 0,
  nodes: new Map(), pending: new Map(), drag: null, sizing: false,
};

// Only the dashboard docks; the Claude Code and meeting windows are one thing each.
function dockHere() {
  return !slot('terminalWindowOnly') && !slot('meetingWindowOnly');
}

function dockLoad() {
  if (dock.loaded) return;
  dock.loaded = true;
  const kept = floatLoad(DOCK_STORE);
  if (Array.isArray(kept.groups)) {
    dock.groups = kept.groups.filter((g) => g && typeof g.id === 'string' && Array.isArray(g.tabs)).map((g) => ({
      id: g.id, at: ['left', 'right'].includes(g.at) ? g.at : 'float', tabs: g.tabs.filter((k) => typeof k === 'string'), active: g.active ?? null,
      w: Number(g.w) || DOCK_COLUMN.size, place: g.place && typeof g.place === 'object' ? g.place : {},
    }));
    dock.hidden = kept.hidden === true;
    dock.claudeWas = kept.claudeWas ?? null;
    dock.lastFloat = kept.lastFloat ?? null;
    return;
  }
  // An older version's one browser, which floated or was pinned to the right: its tab goes back where it was.
  const old = floatLoad('cc.browser.panel');
  if (Object.keys(old).length) dock.legacy = old;
}

function dockSave() {
  const groups = dock.groups.map(({ id, at, tabs, active, w, place }) => ({ id, at, tabs, active, w, place }));
  floatSave(DOCK_STORE, { groups, hidden: dock.hidden, claudeWas: dock.claudeWas, lastFloat: dock.lastFloat });
}

const dockGroup = (id) => dock.groups.find((g) => g.id === id) ?? null;
const dockGroupWith = (key) => dock.groups.find((g) => g.tabs.includes(key)) ?? null;
const dockSide = (at) => dock.groups.filter((g) => g.at === at);
const dockBrowserKey = (key) => key !== CLAUDE_TAB;

function dockGroupOf(key) {
  return dockGroupWith(key)?.id ?? null;
}

function dockHas(key) {
  return Boolean(dockGroupWith(key));
}

function dockNewGroup(at, tabs, extra = {}) {
  dock.made += 1;
  const g = { id: 'g' + Date.now().toString(36) + dock.made.toString(36), at, tabs: [...tabs], active: tabs[0] ?? null, w: DOCK_COLUMN.size, place: {}, ...extra };
  return g;
}

// A column goes in at its place among that side's columns, counted from the left as they were before it moved.
function dockInsertColumn(g, at, index) {
  const was = g.at === at ? dockSide(at).indexOf(g) : -1;
  dock.groups = dock.groups.filter((x) => x !== g);
  g.at = at;
  const before = dockSide(at)[was >= 0 && was < index ? index - 1 : index];
  if (before) dock.groups.splice(dock.groups.indexOf(before), 0, g);
  else dock.groups.push(g);
}

// Empty groups go, remembering where a floating one was for the next; each shows a tab it has.
function dockTidy() {
  for (const g of dock.groups) {
    if (!g.tabs.includes(g.active)) g.active = g.tabs[0] ?? null;
    if (!g.tabs.length && g.at === 'float' && Object.keys(g.place).length) dock.lastFloat = g.place;
  }
  dock.groups = dock.groups.filter((g) => g.tabs.length);
}

function dockTake(key) {
  for (const g of dock.groups) {
    const at = g.tabs.indexOf(key);
    if (at < 0) continue;
    g.tabs.splice(at, 1);
    if (g.active === key) g.active = g.tabs[Math.max(0, at - 1)] ?? null;
  }
}

// Where browsers go when nothing says otherwise: a floating group of them, or a new one where the last was.
function dockHome() {
  const floating = dock.groups.find((g) => g.at === 'float' && g.tabs.some(dockBrowserKey));
  if (floating) return floating;
  const old = dock.legacy;
  dock.legacy = null;
  if (old?.pinned) {
    const g = dockNewGroup('right', [], { w: Number(old.w) || DOCK_COLUMN.size });
    dock.groups.push(g);
    return g;
  }
  const g = dockNewGroup('float', [], { place: old ? { x: old.x, y: old.y, w: old.w, h: old.h } : { ...(dock.lastFloat ?? {}) } });
  dock.groups.push(g);
  return g;
}

// A tab the page has just made, which the app has yet to say it has.
function dockAdd(key, groupId = null) {
  dockLoad();
  dock.pending.set(key, Date.now());
  const g = dockGroup(groupId) ?? dockHome();
  const at = g.tabs.indexOf(g.active);
  g.tabs.splice(at < 0 ? g.tabs.length : at + 1, 0, key);
  g.active = key;
  if (g.at === 'float') dock.hidden = false;
  dockSave();
  dockPaint();
  if (g.at === 'float') floatFront(dock.nodes.get(g.id)?.host);
}

// The browser's tabs as the app has them: gone ones leave their groups, and ones it opened, from a link, go beside the tab they came from.
function dockSync(keys, openers = {}) {
  dockLoad();
  const live = new Set(keys);
  for (const key of keys) dock.pending.delete(key);
  const waiting = (key) => (dock.pending.get(key) ?? 0) > Date.now() - DOCK_PENDING_MS;
  for (const g of dock.groups) g.tabs = g.tabs.filter((key) => !dockBrowserKey(key) || live.has(key) || waiting(key));
  dockTidy();
  for (const key of keys) {
    if (dockHas(key)) continue;
    const from = openers[key] ? dockGroupWith(openers[key]) : null;
    const g = from ?? dockHome();
    if (from) {
      g.tabs.splice(g.tabs.indexOf(openers[key]) + 1, 0, key);
      g.active = key;
    } else {
      g.tabs.push(key);
      g.active ??= key;
    }
  }
  dockTidy();
  dockSave();
  dockPaint();
}

function dockVisible(g) {
  return g.at !== 'float' || !dock.hidden;
}

// Whether a tab is in view: it is its group's tab, and its group is out. Claude not docked at all is neither.
function dockShows(key) {
  const g = dockGroupWith(key);
  if (!g) return key === CLAUDE_TAB ? null : false;
  return dockVisible(g) && g.active === key && Boolean(dock.nodes.get(g.id)?.host?.isConnected);
}

function dockGroupShown(key) {
  const g = dockGroupWith(key);
  return Boolean(g) && dockVisible(g);
}

function dockBrowsersShown() {
  return dock.groups.some((g) => dockVisible(g) && g.tabs.some(dockBrowserKey));
}

function dockDragging() {
  return Boolean(dock.drag?.moved) || dock.sizing;
}

// A tab brought into view: its group's tab, its group out, and in front if it floats.
function dockReveal(key) {
  const g = dockGroupWith(key);
  if (!g) return false;
  const changed = g.active !== key || (g.at === 'float' && dock.hidden);
  g.active = key;
  if (g.at === 'float') dock.hidden = false;
  if (changed) {
    dockSave();
    dockPaint();
  }
  if (g.at === 'float') floatFront(dock.nodes.get(g.id)?.host);
  return true;
}

// The rail's Browser: the floating browsers out, in front of whatever covers them, or put away; docked ones, the address of the one in use.
function dockToggleBrowsers() {
  dockLoad();
  const floats = dock.groups.filter((g) => g.at === 'float' && g.tabs.some(dockBrowserKey));
  if (!floats.length) {
    const t = slot('browserInUse');
    if (t) t.address.focus();
    return;
  }
  if (dock.hidden) {
    dock.hidden = false;
    dockSave();
    dockPaint();
    return floatFront(dock.nodes.get(floats[0].id)?.host);
  }
  const covered = floats.find((g) => dockCovered(dock.nodes.get(g.id)?.host));
  if (covered) {
    floatFront(dock.nodes.get(covered.id).host);
    return slot('browserPlaceAll');
  }
  dockHideBrowsers();
}

function dockHideBrowsers() {
  dock.hidden = true;
  dockSave();
  dockPaint();
}

function dockCovered(host) {
  if (!host || typeof document.elementFromPoint !== 'function') return false;
  const r = host.getBoundingClientRect();
  const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  return Boolean(hit) && !host.contains(hit);
}

// Claude docks as a tab; closing it while docked keeps its place, so it opens there again.
function dockClaude(at) {
  dockLoad();
  dockTake(CLAUDE_TAB);
  dockTidy();
  const g = dockNewGroup(at, [CLAUDE_TAB]);
  dockInsertColumn(g, at, at === 'left' ? dockSide('left').length : 0);
  dock.claudeWas = null;
  dockSave();
  dockPaint();
  slot('claudePaint');
  slot('claudeFocusBox');
}

function dockFloatClaude(point = null) {
  dockTake(CLAUDE_TAB);
  dockTidy();
  dock.claudeWas = null;
  dockSave();
  dockPaint();
  slot('claudeFloatAt', point);
}

// The Claude panel opens and closes on its own; the dock follows it.
function dockClaudeFollow() {
  if (!dockHere()) return;
  dockLoad();
  const g = dockGroupWith(CLAUDE_TAB);
  const shown = Boolean(slot('claudePanelShown'));
  if (g && !shown) {
    dock.claudeWas = { group: g.id, at: g.at, index: g.tabs.indexOf(CLAUDE_TAB), column: dockSide(g.at).indexOf(g) };
    dockTake(CLAUDE_TAB);
    dockTidy();
  } else if (!g && shown && dock.claudeWas) {
    const was = dock.claudeWas;
    dock.claudeWas = null;
    const back = dockGroup(was.group);
    if (back) {
      back.tabs.splice(Math.min(was.index, back.tabs.length), 0, CLAUDE_TAB);
      back.active = CLAUDE_TAB;
    } else if (was.at !== 'float') dockInsertColumn(dockNewGroup(was.at, [CLAUDE_TAB]), was.at, Math.max(0, was.column ?? 0));
  } else return;
  dockSave();
  dockPaint();
}

function renderDock() {
  if (!dockHere()) return;
  dockLoad();
  dockClaudeFollow();
  dockPaint();
}

// What a tab shows: its title and icon in the strip, and its page or panel in the body.
function dockContent(key) {
  if (key === CLAUDE_TAB) {
    const host = byId('claude-panel');
    if (!host || !slot('claudePanelShown')) return null;
    const code = Boolean(slot('claudeCodeHere'));
    return { node: host, title: code ? 'Claude Code' : 'Claude', icon: code ? 'terminal' : 'message', asking: Boolean(code && state?.claudeCode?.asking) };
  }
  const t = slot('browserTab', key);
  return t ? { ...t, icon: 'globe' } : null;
}

function dockPaint() {
  if (!dockHere() || !dock.loaded) return;
  const narrow = floatNarrow();
  const sides = { left: dockSideHost('left'), right: dockSideHost('right') };
  const claude = byId('claude-panel');
  const seen = new Set();
  for (const g of dock.groups) {
    const shown = g.tabs.map((key) => [key, dockContent(key)]).filter(([, c]) => c);
    const n = dockNode(g);
    seen.add(g.id);
    n.host.hidden = !shown.length || !dockVisible(g);
    n.host.classList.toggle('float', g.at === 'float' || narrow);
    n.host.classList.toggle('dcol', g.at !== 'float' && !narrow);
    n.host.dataset.at = g.at;
    const active = shown.some(([key]) => key === g.active) ? g.active : shown[0]?.[0];
    n.host.classList.toggle('showing-browser', Boolean(active) && active !== CLAUDE_TAB);
    const focused = n.tabs.contains(document.activeElement) ? document.activeElement.closest?.('.dg-tab')?.dataset.tab : null;
    n.tabs.replaceChildren(...shown.map(([key, c]) => dockTabNode(g, key, c, key === active)), browserHereSafe() ? dockNewTabButton(g) : null);
    if (focused) n.tabs.querySelector('[data-tab="' + focused + '"]')?.focus({ preventScroll: true });
    n.tools.replaceChildren(...dockTools(g));
    for (const [key, c] of shown) {
      if (c.node.parentNode !== n.body) n.body.append(c.node);
      c.node.hidden = key !== active || (key === CLAUDE_TAB && !slot('claudePanelShown'));
      if (key === CLAUDE_TAB) {
        c.node.classList.remove('float', 'float-back');
        c.node.classList.add('docked');
        Object.assign(c.node.style, { left: '', top: '', width: '', height: '' });
      }
    }
    if ((g.at === 'float' || narrow) && n.host.parentNode !== document.body) document.body.append(n.host);
  }
  // Put in order only when they are not, since moving a column would take the focus out of it.
  for (const at of ['left', 'right']) {
    const want = narrow ? [] : dockSide(at).map((g) => dock.nodes.get(g.id).host);
    const have = [...sides[at].childNodes];
    if (have.length !== want.length || have.some((node, i) => node !== want[i])) sides[at].replaceChildren(...want);
  }
  for (const [id, n] of dock.nodes) if (!seen.has(id)) {
    n.host.remove();
    dock.nodes.delete(id);
  }
  if (claude && !dockHas(CLAUDE_TAB) && claude.parentNode !== document.body) {
    claude.classList.remove('docked');
    claude.classList.add('float');
    document.body.append(claude);
  }
  dockFit(sides, narrow);
  slot('browserRail');
  slot('browserPlaceAll');
}

function browserHereSafe() {
  return Boolean(slot('browserHere'));
}

function dockSideHost(at) {
  const id = 'dock-' + at;
  const found = byId(id);
  if (found) return found;
  const host = el('div', { id, class: 'dock', 'data-at': at });
  document.body.append(host);
  return host;
}

function dockNode(g) {
  if (dock.nodes.has(g.id)) return dock.nodes.get(g.id);
  const tabs = el('div', { class: 'dg-tabs', role: 'tablist' });
  const tools = el('div', { class: 'dg-tools' });
  const body = el('div', { class: 'dg-body' });
  const host = el('section', { class: 'dgroup', 'data-group': g.id, role: 'region', 'aria-label': 'Docked tabs', tabindex: '-1' },
    el('header', { class: 'dg-head', onpointerdown: (e) => dockHeadDown(e, g.id) }, tabs, tools),
    body,
    el('div', { class: 'dg-edge', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Drag to size the column', onpointerdown: (e) => dockEdgeDrag(e, g.id) }),
    el('div', { class: 'float-grip', 'aria-hidden': 'true', onpointerdown: (e) => dockGrip(e, g.id) }));
  floatFrontOnUse(host);
  const n = { host, tabs, tools, body };
  dock.nodes.set(g.id, n);
  return n;
}

function dockTabNode(g, key, c, active) {
  const close = key === CLAUDE_TAB ? () => slot('closeClaudePanel') : () => slot('browserCloseTab', key);
  return el('div', { class: 'dg-tab', role: 'tab', tabindex: '0', 'data-tab': key, 'aria-selected': String(active), title: c.url || c.title,
    onpointerdown: (e) => dockTabDown(e, g.id, key), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dockPick(key); } } },
  icon(c.icon), el('span', { class: 'dg-name' }, c.title), c.asking ? el('span', { class: 'cp-dot hot' }) : null, c.loading ? el('span', { class: 'dg-busy', 'aria-label': 'Loading' }) : null,
  el('button', { type: 'button', class: 'icon-only dg-x', title: 'Close ' + c.title, 'aria-label': 'Close ' + c.title, onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); close(); } }, icon('x')));
}

function dockNewTabButton(g) {
  return el('button', { type: 'button', class: 'icon-only dg-new', title: 'New browser tab (⌘T)', 'aria-label': 'New browser tab', onpointerdown: (e) => e.stopPropagation(), onclick: () => slot('browserNewTab', g.id) }, icon('plus'));
}

function dockTool(title, iconName, onclick) {
  return el('button', { type: 'button', class: 'icon-only', title, 'aria-label': title, onpointerdown: (e) => e.stopPropagation(), onclick }, icon(iconName));
}

function dockTools(g) {
  if (g.at !== 'float') return [dockTool('Float it over the dashboard', 'float', () => dockMoveGroup(g.id, null))];
  const browsers = g.tabs.some(dockBrowserKey);
  return [
    dockTool('Dock it at the left, beside the side bar', 'panel-left', () => dockMoveGroup(g.id, { kind: 'column', at: 'left', index: dockSide('left').length })),
    dockTool('Dock it at the right', 'panel-right', () => dockMoveGroup(g.id, { kind: 'column', at: 'right', index: 0 })),
    browsers ? dockTool('Put the browsers away (B)', 'x', () => slot('browserClose')) : null,
  ].filter(Boolean);
}

function dockPick(key) {
  const g = dockGroupWith(key);
  if (!g) return;
  g.active = key;
  dockSave();
  dockPaint();
  if (key === CLAUDE_TAB) slot('claudeFocusBox');
}

function dockRailRight() {
  const rail = document.querySelector?.('.rail')?.getBoundingClientRect?.();
  return rail?.right > 0 ? rail.right : DOCK_RAIL;
}

// Columns at their widths while they fit, all made narrower once they do not, so the dashboard keeps room of its own.
function dockWidths(narrow) {
  const columns = narrow ? [] : dock.groups.filter((g) => g.at !== 'float' && !dock.nodes.get(g.id)?.host.hidden);
  const want = columns.map((g) => floatClamp(g.w, DOCK_COLUMN.min, 4000));
  const budget = Math.max(columns.length * DOCK_COLUMN.min, (window.innerWidth || 1400) - dockRailRight() - DOCK_LEAVE);
  const total = want.reduce((a, b) => a + b, 0);
  const scale = total > budget ? budget / total : 1;
  return new Map(columns.map((g, i) => [g.id, Math.max(DOCK_COLUMN.min, Math.floor(want[i] * scale))]));
}

// What the docked columns take from each side, which the dashboard and the floating panels keep clear of.
function dockReserved(at = 'right') {
  if (!dockHere() || !dock.loaded) return 0;
  const widths = dockWidths(floatNarrow());
  return dock.groups.filter((g) => g.at === at && widths.has(g.id)).reduce((sum, g) => sum + widths.get(g.id), 0);
}

function dockFit(sides, narrow) {
  const widths = dockWidths(narrow);
  for (const g of dock.groups) {
    const n = dock.nodes.get(g.id);
    if (!n) continue;
    if (g.at === 'float' || narrow) floatFit(n.host, g.place, { min: DOCK_FLOAT_MIN, size: DOCK_FLOAT_SIZE });
    else Object.assign(n.host.style, { left: '', top: '', height: '', width: (widths.get(g.id) ?? DOCK_COLUMN.size) + 'px' });
  }
  const left = dockReserved('left');
  const right = dockReserved('right');
  sides.left.style.left = dockRailRight() + 'px';
  sides.left.hidden = !left;
  sides.right.hidden = !right;
  document.body.classList.toggle('dock-left', left > 0);
  document.body.classList.toggle('dock-right', right > 0);
  document.body.style.setProperty?.('--dock-left', left + 'px');
  document.body.style.setProperty?.('--dock-right', right + 'px');
}

// Moving a group: into another, to a column's place, or floating, at a point if it was dropped there.
function dockMoveGroup(id, zone, point = null) {
  const g = dockGroup(id);
  if (!g) return;
  if (zone?.kind === 'into') {
    const to = dockGroup(zone.group);
    if (!to || to === g) return;
    to.tabs.push(...g.tabs);
    to.active = g.active;
    g.tabs = [];
  } else if (zone?.kind === 'column') dockInsertColumn(g, zone.at, zone.index);
  else if (g.at !== 'float') {
    g.at = 'float';
    if (point) g.place = { x: point.x - 120, y: point.y - 16, w: DOCK_FLOAT_SIZE.w, h: DOCK_FLOAT_SIZE.h };
    dock.hidden = false;
  }
  dockTidy();
  dockSave();
  dockPaint();
  const front = dock.nodes.get(dockGroupWith(g.active ?? '')?.id ?? '')?.host;
  if (front?.classList.contains('float')) floatFront(front);
}

// Moving one tab: into a group, to a new column, or out on its own, where Claude goes back to its own panel.
function dockMoveTab(key, zone, point = null) {
  const from = dockGroupWith(key);
  if (zone?.kind === 'into') {
    const to = dockGroup(zone.group);
    if (!to || to === from) return;
    dockTake(key);
    to.tabs.push(key);
    to.active = key;
  } else if (zone?.kind === 'column') {
    if (from?.tabs.length === 1 && from.at === zone.at) return dockMoveGroup(from.id, zone);
    dockTake(key);
    dockInsertColumn(dockNewGroup(zone.at, [key]), zone.at, zone.index);
  } else if (key === CLAUDE_TAB) return dockFloatClaude(point);
  else {
    if (from?.at === 'float' && from.tabs.length === 1) return dockMoveGroup(from.id, null, point);
    dockTake(key);
    dock.groups.push(dockNewGroup('float', [key], { place: point ? { x: point.x - 120, y: point.y - 16 } : {} }));
    dock.hidden = false;
  }
  if (key === CLAUDE_TAB) dock.claudeWas = null;
  dockTidy();
  dockSave();
  dockPaint();
  if (key === CLAUDE_TAB) slot('claudePaint');
  const to = dock.nodes.get(dockGroupOf(key) ?? '')?.host;
  if (to?.classList.contains('float')) floatFront(to);
}

// Where a drop at a point would put what is dragged: a group's tabs or the middle of its body joins it, a column's side makes
// a column beside it, the dashboard's left or right edge a column there; anywhere else floats it.
function dockZoneAt(x, y, drag) {
  const vw = window.innerWidth || 1400;
  const vh = window.innerHeight || 900;
  for (const g of [...dock.groups].reverse()) {
    const n = dock.nodes.get(g.id);
    if (!n || n.host.hidden || g.id === drag.group) continue;
    const r = n.host.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const into = { kind: 'into', group: g.id, rect: r };
    if (g.at === 'float' || n.host.classList.contains('float')) return into;
    const head = n.tabs.parentNode.getBoundingClientRect();
    if (y <= head.bottom) return into;
    const quarter = r.width / 4;
    const index = dockSide(g.at).indexOf(g);
    if (x < r.left + quarter) return { kind: 'column', at: g.at, index, rect: { left: r.left, top: 0, width: r.width / 2, height: vh } };
    if (x > r.right - quarter) return { kind: 'column', at: g.at, index: index + 1, rect: { left: r.left + r.width / 2, top: 0, width: r.width / 2, height: vh } };
    return into;
  }
  if (floatNarrow()) return null;
  const leftEdge = dockRailRight() + dockReserved('left');
  const rightEdge = vw - dockReserved('right');
  if (x >= dockRailRight() && x < leftEdge + DOCK_EDGE) return { kind: 'column', at: 'left', index: dockSide('left').length, rect: { left: leftEdge, top: 0, width: DOCK_HINT, height: vh } };
  if (x > rightEdge - DOCK_EDGE && x <= rightEdge) return { kind: 'column', at: 'right', index: 0, rect: { left: rightEdge - DOCK_HINT, top: 0, width: DOCK_HINT, height: vh } };
  return null;
}

// A press on a tab picks it; pulled further than a nudge, it is dragged.
function dockTabDown(e, groupId, key) {
  if (e.button !== 0) return;
  e.stopPropagation();
  dockPress(e, { tab: key, from: groupId, label: dockContent(key)?.title ?? '' }, () => dockPick(key));
}

// A press on a group's header away from its tabs drags the group: a floating one moves as you go, a column is lifted out.
function dockHeadDown(e, groupId) {
  if (e.button !== 0 || e.target.closest?.('button, .dg-tab')) return;
  const g = dockGroup(groupId);
  if (!g) return;
  if (g.at === 'float' && !floatNarrow()) return dockFloatMove(e, g);
  dockPress(e, { group: groupId, label: dockContent(g.active)?.title ?? '' });
}

function dockPress(e, drag, click = null) {
  const start = { x: e.clientX, y: e.clientY };
  dock.drag = { ...drag, moved: false, zone: null };
  const move = (m) => {
    const d = dock.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(m.clientX - start.x, m.clientY - start.y) < DOCK_START) return;
    if (!d.moved) dockLift(d);
    dockOver(d, m.clientX, m.clientY);
  };
  const up = (u) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    const d = dock.drag;
    dock.drag = null;
    if (!d?.moved) return click?.();
    dockLand(d);
    const point = { x: u.clientX, y: u.clientY };
    if (d.stay) return dockPaint();
    if (d.tab) dockMoveTab(d.tab, d.zone, point);
    else dockMoveGroup(d.group, d.zone, point);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
}

// A floating group moves as it is dragged and docks if it is let go where it would.
function dockFloatMove(e, g) {
  const host = dock.nodes.get(g.id).host;
  const track = dockTrack(e, { group: g.id, live: true });
  floatDrag(e, 'move', host, (rect, done) => {
    if (rect) g.place = { ...g.place, ...rect };
    if (!done) return floatFit(host, g.place, { min: DOCK_FLOAT_MIN, size: DOCK_FLOAT_SIZE });
    const d = track();
    if (d?.zone) return dockMoveGroup(g.id, d.zone);
    dockSave();
    dockPaint();
  });
}

// Watches a drag that moves something as it goes, for where it would dock; the returned call ends it and says where it was let go.
function dockTrack(e, drag) {
  const start = { x: e.clientX, y: e.clientY };
  dock.drag = { ...drag, moved: false, zone: null };
  const move = (m) => {
    const d = dock.drag;
    if (!d || (!d.moved && Math.hypot(m.clientX - start.x, m.clientY - start.y) < DOCK_START)) return;
    if (!d.moved) dockLift(d);
    dockOver(d, m.clientX, m.clientY);
  };
  addEventListener('pointermove', move);
  return () => {
    removeEventListener('pointermove', move);
    const d = dock.drag;
    dock.drag = null;
    if (d?.moved) dockLand(d);
    return d;
  };
}

// The Claude panel's own header, dragged while it floats, docks it if it is let go where it would.
function dockWatch(e, key) {
  if (!dockHere() || floatNarrow() || e.button !== 0) return;
  dockLoad();
  const track = dockTrack(e, { tab: key, from: null, live: true });
  const up = () => {
    removeEventListener('pointerup', up);
    const d = track();
    if (d?.zone) dockMoveTab(key, d.zone);
  };
  addEventListener('pointerup', up);
}

function dockLift(d) {
  d.moved = true;
  document.body.classList.add('docking');
  if (!d.live) {
    d.ghost = el('div', { class: 'dock-ghost', 'aria-hidden': 'true' }, d.label || 'Tab');
    document.body.append(d.ghost);
  }
  d.hint = el('div', { class: 'dock-hint', 'aria-hidden': 'true', hidden: true });
  document.body.append(d.hint);
  slot('browserPlaceAll');
}

function dockOver(d, x, y) {
  d.zone = dockZoneAt(x, y, d);
  if (d.tab && d.zone?.kind === 'into' && d.zone.group === d.from) d.zone = null;
  if (d.ghost) Object.assign(d.ghost.style, { left: x + 12 + 'px', top: y + 12 + 'px' });
  d.hint.hidden = !d.zone;
  if (d.zone) {
    const r = d.zone.rect;
    Object.assign(d.hint.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  // Let go over where it came from, it stays put rather than floating out.
  const own = d.live ? null : dock.nodes.get(d.from ?? d.group)?.host.getBoundingClientRect();
  d.stay = !d.zone && Boolean(own) && x >= own.left && x <= own.right && y >= own.top && y <= own.bottom;
}

function dockLand(d) {
  document.body.classList.remove('docking');
  d?.ghost?.remove();
  d?.hint?.remove();
  slot('browserPlaceAll');
}

// A column's inner edge sizes it; the pages hide meanwhile, so the drag is not lost over them.
function dockEdgeDrag(e, groupId) {
  const g = dockGroup(groupId);
  const n = dock.nodes.get(groupId);
  if (!g || !n || g.at === 'float' || e.button !== 0) return;
  e.preventDefault();
  const start = { x: e.clientX, w: n.host.getBoundingClientRect().width || g.w };
  dock.sizing = true;
  slot('browserPlaceAll');
  const move = (m) => {
    const by = g.at === 'right' ? start.x - m.clientX : m.clientX - start.x;
    g.w = Math.round(Math.max(DOCK_COLUMN.min, start.w + by));
    dockFit({ left: dockSideHost('left'), right: dockSideHost('right') }, false);
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    dock.sizing = false;
    g.w = Math.round(n.host.getBoundingClientRect().width || g.w);
    dockSave();
    dockPaint();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
}

function dockGrip(e, groupId) {
  const g = dockGroup(groupId);
  const host = dock.nodes.get(groupId)?.host;
  if (!g || !host || g.at !== 'float') return;
  floatDrag(e, 'size', host, (rect, done) => {
    if (rect) g.place = { ...g.place, ...rect };
    if (done) {
      dockSave();
      return dockPaint();
    }
    floatFit(host, g.place, { min: DOCK_FLOAT_MIN, size: DOCK_FLOAT_SIZE });
  });
}

// Jump to… can open a tab and dock or float Claude, for those who would rather not drag.
function dockActions() {
  if (!dockHere()) return [];
  const docked = dockHas(CLAUDE_TAB);
  const claude = slot('claudeCodeHere') ? 'Claude Code' : 'Claude';
  const dockAt = (at) => () => {
    if (!slot('claudePanelShown')) slot('openClaudePanel', true);
    dockClaude(at);
  };
  return [
    slot('browserHere') ? { id: 'act-browser-new', group: 'Actions', label: 'New browser tab', detail: 'beside the one in use, or floating; ⌘T', icon: 'globe', terms: ['web', 'localhost', 'preview'], run: () => slot('browserNewTab', dockGroupOf(slot('browserLast'))) } : null,
    { id: 'act-dock-left', group: 'Actions', label: 'Dock ' + claude + ' at the left', detail: 'a column beside the side bar', icon: 'panel-left', terms: ['pin', 'column'], run: dockAt('left') },
    { id: 'act-dock-right', group: 'Actions', label: 'Dock ' + claude + ' at the right', detail: 'a column at the right edge', icon: 'panel-right', terms: ['pin', 'column'], run: dockAt('right') },
    docked ? { id: 'act-dock-float', group: 'Actions', label: 'Float ' + claude + ' over the dashboard', icon: 'float', run: () => dockFloatClaude() } : null,
  ].filter(Boolean);
}

addEventListener('resize', () => dockPaint());
