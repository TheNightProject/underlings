// An agent's own session, open in its window as Claude Code's full interface: slash commands, /mcp and all.
// The pty lives in the app like the Claude panel's, so closing the window leaves the session running until it ends.
const agentSessions = new Map();

function agentSessionHere() {
  return slot('claudeCodeHere') === true;
}

function agentSessionOf(handle) {
  if (!agentSessions.has(handle)) {
    agentSessions.set(handle, { screen: el('div', { class: 'aw-term', id: 'agent-session-' + handle, 'aria-label': 'Its session' }), term: null, fit: null, mounting: null, attached: false, opening: false });
  }
  return agentSessions.get(handle);
}

function agentSessionTerm(handle) {
  return agentSessions.get(handle)?.term ?? null;
}

// Shown from the moment you open it, before its terminal has started, until it ends.
function agentSessionShown(a) {
  return agentSessionHere() && (a.session === true || Boolean(agentSessions.get(a.handle)?.opening));
}

async function agentSessionOpen(a, busyId) {
  const done = await matrixAct('agent-session', { handle: a.handle }, busyId);
  if (!done) return;
  agentSessionOf(a.handle).opening = true;
  render(true);
}

// Once it has started, its end is the agent no longer holding a session, and the window goes back to the conversation.
function agentSessionSeen(a) {
  const s = agentSessions.get(a.handle);
  if (s && a.session === true) s.opening = false;
}

function agentSessionBack(handle) {
  const s = agentSessions.get(handle);
  if (s) s.opening = false;
  render(true);
}

function agentSessionButton(a, alive, id) {
  if (!agentSessionHere()) return null;
  const run = () => agentSessionOpen(a, id);
  const title = 'Open its session here, with the full Claude Code interface: slash commands, /mcp and all';
  return alive && !a.session
    ? guarded(id, 'Open session', 'terminal', 'Stop it in the background and open its session here?', run)
    : el('button', { title, disabled: ui.busy.has(id), onclick: run }, icon('terminal'), 'Open session');
}

function agentSessionBar(a) {
  const end = agentKeyId(a, 'stop');
  return el('div', { class: 'actions aw-session-bar' },
    a.session
      ? guarded(end, 'End session', 'square', 'End ' + a.name + '\'s session?', () => matrixAct('agent-stop', { handle: a.handle }, end))
      : el('button', { onclick: () => agentSessionBack(a.handle) }, icon('chevron-left'), 'Back to the conversation'),
    el('span', { class: 'meta' }, a.session ? 'Its session runs here until you end it or type /exit; nothing runs it in the background meanwhile.' : 'Starting its session…'));
}

function agentSessionScreen(a) {
  const s = agentSessionOf(a.handle);
  s.mounting ??= claudeCodeLoad().then(() => agentSessionMount(a.handle, s));
  if (!s.attached) s.mounting.then(() => agentSessionAttach(a.handle, s), (e) => s.screen.replaceChildren(el('p', { class: 'tw-note' }, 'The terminal did not load: ' + e.message)));
  return s.screen;
}

function agentSessionMount(handle, s) {
  const term = claudeCodeTerminal(handle);
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(s.screen);
  Object.assign(s, { term, fit });
  claudeCodeListen();
  term.onData((data) => ccTerminal.write(data, handle));
  term.onResize(({ cols, rows }) => ccTerminal.resize(cols, rows, handle));
  new ResizeObserver(() => agentSessionFit(s)).observe(s.screen);
}

// A hidden screen measures as nothing, and fitting to that would squeeze Claude Code to two columns.
function agentSessionFit(s) {
  if (s.fit && s.screen.offsetWidth > 0 && s.screen.offsetHeight > 0) s.fit.fit();
}

function agentSessionAttach(handle, s) {
  if (s.attached || !s.term) return;
  s.attached = true;
  agentSessionFit(s);
  ccTerminal.attach(s.term.cols, s.term.rows, handle);
  s.term.focus();
}

// The window let go of it, so opening it again draws the screen as it is now.
function agentSessionLetGo(handle) {
  const s = agentSessions.get(handle);
  if (s) s.attached = false;
}

function agentSessionFocus(handle) {
  agentSessions.get(handle)?.term?.focus();
}
