import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPage } from './testkit.mjs';

const AT = '2026-11-11T12:00:00Z';
const HANDLE = 'claude:00000001-0000-4000-8000-000000000000';

function agent(extra = {}) {
  return {
    handle: HANDLE, name: 'kickoff-PAY-12', title: 'kickoff PAY-12', kind: 'kickoff', mr: null, ticket: 'PAY-12', worktree: null, cwd: '/work',
    state: 'done', since: 1000, lastAt: Date.parse(AT), alive: false, session: false, said: '', outcome: 'success', ask: null, ...extra,
  };
}

function snapshot(agents, code = true) {
  return {
    generatedAt: AT, shell: 'app', version: { ui: 1, lib: 1, worker: 1, loaded: 1 }, agents, artifacts: [],
    attention: { cards: [], agents: [], system: [], count: 0, prefs: {}, toasts: [], offers: [] },
    claude: { available: true, tools: true, current: null, history: [], cwd: '/work', canPopOut: true, poppedOut: false, onTop: null, titles: {} },
    claudeCode: { available: code, asking: false },
    matrix: {
      available: true, me: 'frank', paused: false, holdSeconds: null, holdWhileReviewing: false,
      inbox: { fetchedAt: AT, loading: false, error: null, repoCount: 1, rows: [] },
      fullAuto: [], roster: [], watches: [], verdicts: {}, queue: [], runs: [], autoPasses: [],
    },
  };
}

// The app's preload and xterm.js, as far as an agent's session uses them.
function terminalKit() {
  const bridge = { attached: [], written: [], resized: [], listeners: [] };
  const terms = [];
  const globals = {
    ccTerminal: {
      attach: (cols, rows, key) => bridge.attached.push([cols, rows, key ?? null]),
      write: (data, key) => bridge.written.push([data, key ?? null]),
      resize: (cols, rows, key) => bridge.resized.push([cols, rows, key ?? null]),
      onData: (fn) => bridge.listeners.push(fn),
    },
    Terminal: class {
      constructor(options) {
        Object.assign(this, { options, cols: 90, rows: 30, shown: [], focused: 0 });
        this.buffer = { active: { type: 'normal', length: 0, baseY: 0, viewportY: 0, cursorY: 0, getNullCell: () => ({}), getLine: () => undefined }, onBufferChange() {} };
        terms.push(this);
      }
      loadAddon() {}
      registerLinkProvider() {}
      attachCustomKeyEventHandler(fn) { this.key = fn; }
      open(parent) { Object.assign(this, { parent, element: parent }); }
      onWriteParsed() {}
      onScroll() {}
      onData(fn) { this.typed = fn; }
      onResize() {}
      registerMarker() { return { line: 0, isDisposed: false, dispose() {} }; }
      registerDecoration() { return null; }
      write(data) { this.shown.push(data); }
      focus() { this.focused += 1; }
    },
    FitAddon: { FitAddon: class Fit { fit() {} } },
    WebLinksAddon: { WebLinksAddon: class WebLinks {} },
    ResizeObserver: class { observe() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  return { bridge, terms, globals };
}

async function windowPage({ agents = [agent()], code = true, kit = true } = {}) {
  const posts = [];
  const term = kit ? terminalKit() : null;
  const page = await openPage({
    globals: term?.globals,
    respond(path, init) {
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(init.body) });
        return { ok: true, text: 'Done' };
      }
      if (!path.startsWith('/api/agents/conversation')) return null;
      return { ...agents[0], entries: [{ kind: 'said', at: 1, text: 'Both MRs merged.' }], pending: null, partial: null };
    },
  });
  page.show(snapshot(agents, code), 'agents');
  page.run(`agentWinOpen(${JSON.stringify(HANDLE)})`);
  await page.settle(30);
  const writes = () => posts.splice(0).filter((p) => p.path !== '/api/attention/presence');
  return Object.assign(page, { writes, term, again: (next) => page.show(snapshot(next, code), 'agents') });
}

const named = (b) => b.textContent || b.getAttribute('title');
const button = (page, label) => page.$$('#agent-window button').find((b) => named(b) === label);

test('in the app, an agent\'s window offers its session; anywhere else it does not', async () => {
  const app = await windowPage();
  assert.ok(button(app, 'Open session'), 'the app can run it');
  for (const page of [await windowPage({ code: false }), await windowPage({ kit: false })]) {
    assert.equal(button(page, 'Open session'), undefined);
    assert.ok(button(page, 'Open in Terminal'), 'Terminal is still there');
  }
});

test('Open session opens the agent\'s own session in its window: the full terminal in place of the conversation, typing reaching that session', async () => {
  const page = await windowPage();
  button(page, 'Open session').click();
  await page.settle(30);
  assert.deepEqual(page.writes(), [{ path: '/api/matrix/agent-session', body: { handle: HANDLE } }]);
  assert.ok(page.$('#agent-window .aw-term'), 'the terminal is in the window');
  assert.equal(page.$('#agent-window .screen .chat'), null, 'the conversation gives way to it');
  assert.equal(page.$('#agent-window .reply textarea'), null, 'and so does the follow-up box: the session is where you type');
  assert.deepEqual(page.term.bridge.attached, [[90, 30, HANDLE]], 'it attaches to this agent\'s session, not the Claude panel\'s');
  const [term] = page.term.terms;
  term.typed('/mcp\r');
  assert.deepEqual(page.term.bridge.written, [['/mcp\r', HANDLE]]);
  assert.deepEqual(page.errors, []);
});

test('what each session says reaches only its own terminal', async () => {
  const page = await windowPage();
  button(page, 'Open session').click();
  await page.settle(30);
  const [listen] = page.term.bridge.listeners;
  listen('from the agent', HANDLE);
  listen('from the Claude panel', null);
  listen('from another agent', 'claude:00000002-0000-4000-8000-000000000000');
  assert.deepEqual(page.term.terms[0].shown, ['from the agent']);
});

test('a working agent is stopped in the background only once you confirm', async () => {
  const page = await windowPage({ agents: [agent({ state: 'working', alive: true })] });
  button(page, 'Open session').click();
  await page.settle(10);
  assert.deepEqual(page.writes(), [], 'the first click only asks');
  assert.ok(button(page, 'Stop it in the background and open its session here?'));
  button(page, 'Stop it in the background and open its session here?').click();
  await page.settle(30);
  assert.deepEqual(page.writes(), [{ path: '/api/matrix/agent-session', body: { handle: HANDLE } }]);
});

test('an open session can be ended from the window, and once it has ended the window is the conversation again', async () => {
  const page = await windowPage();
  button(page, 'Open session').click();
  await page.settle(30);
  page.writes();
  page.again([agent({ session: true, alive: true })]);
  await page.settle(30);
  assert.ok(page.$('#agent-window .aw-term'));
  button(page, 'End session').click();
  button(page, 'End kickoff-PAY-12\'s session?').click();
  await page.settle(30);
  assert.deepEqual(page.writes(), [{ path: '/api/matrix/agent-stop', body: { handle: HANDLE } }]);
  page.again([agent({ session: false, alive: false })]);
  await page.settle(30);
  assert.equal(page.$('#agent-window .aw-term'), null);
  assert.ok(page.$('#agent-window .screen .chat'), 'the conversation is back');
  assert.ok(button(page, 'Open session'), 'and it can be opened again');
});

test('a session already open when the window opens is shown straight away', async () => {
  const page = await windowPage({ agents: [agent({ session: true, alive: true })] });
  assert.ok(page.$('#agent-window .aw-term'));
  assert.deepEqual(page.term.bridge.attached, [[90, 30, HANDLE]]);
  assert.ok(button(page, 'End session'));
});
