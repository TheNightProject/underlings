import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { after, test } from 'node:test';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-session-')));
process.env['UNDERLINGS_STATE_DIR'] = join(root, 'state');
const { BUSY, runSession, sessionArgs } = await import('./session.js');
const { pluginDir } = await import('../plugin.js');

after(() => rmSync(root, { recursive: true, force: true }));

const PLUGIN = ['--plugin-dir', pluginDir()];
const file = { id: 'a1', name: 'kickoff-PAY-12', title: 'kickoff PAY-12', cwd: root, createdAt: '2026-11-10T09:00:00Z' };

// Says what it was started with, and whether the agent read as held by a session while it ran.
function fakeClaude(dir: string): string {
  const bin = join(root, 'fake-session-claude');
  writeFileSync(bin, `#!/bin/sh\necho "$@" > "${dir}/argv"\necho $(cat "${dir}/session.pid") $(cat "${dir}/runner.lock") > "${dir}/held"\nexit 3\n`);
  chmodSync(bin, 0o755);
  return bin;
}

function agentDir(name: string): string {
  const dir = join(root, 'state', 'agents', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'agent.json'), JSON.stringify(file));
  return dir;
}

function heard(): { out: Writable; said: () => string } {
  let text = '';
  const out = new Writable({ write: (chunk, _enc, done) => { text += String(chunk); done(); } });
  return { out, said: () => text };
}

test('a session is the agent\'s own run as the full interface: resumed, in auto mode, never in print mode', () => {
  assert.deepEqual(sessionArgs(file), ['--permission-mode', 'auto', ...PLUGIN, '--resume', 'a1']);
  assert.deepEqual(sessionArgs({ ...file, permissions: 'ask' }), [...PLUGIN, '--resume', 'a1']);
  const review = sessionArgs({ ...file, kind: 'review' });
  assert.ok(review.includes('--mcp-config') && review.includes('mcp__underlings__queue_findings'), 'a review keeps the queue it posts through');
  assert.ok(!review.includes('-p') && !review.includes('stream-json'));
});

test('a session holds the agent\'s lock while it runs and lets go when it ends', async () => {
  const dir = agentDir('held');
  const code = await runSession(dir, fakeClaude(dir), heard().out);
  assert.equal(code, 3, 'it ends with Claude Code\'s own code');
  assert.equal(readFileSync(join(dir, 'argv'), 'utf8').trim(), sessionArgs(file).join(' '));
  assert.deepEqual(readFileSync(join(dir, 'held'), 'utf8').trim().split(/\s+/), [String(process.pid), String(process.pid)], 'the session and the lock were both its own');
  assert.ok(!existsSync(join(dir, 'session.pid')), 'the session is gone');
  assert.ok(!existsSync(join(dir, 'runner.lock')), 'and a run can start again');
});

test('a session will not open over a run going in the background', async () => {
  const dir = agentDir('busy');
  writeFileSync(join(dir, 'runner.lock'), String(process.ppid));
  const { out, said } = heard();
  assert.equal(await runSession(dir, fakeClaude(dir), out), 1);
  assert.match(said(), new RegExp(BUSY));
  assert.ok(!existsSync(join(dir, 'argv')), 'Claude Code never started');
  assert.equal(readFileSync(join(dir, 'runner.lock'), 'utf8'), String(process.ppid), 'the run keeps its lock');
});
