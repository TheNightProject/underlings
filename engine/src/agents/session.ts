import { spawn } from 'node:child_process';
import { pluginArgs } from '../plugin.js';
import { startRunner } from './claude.js';
import { childEnv, claudeBinary, clearSession, extraArgs, launchArgs, launchEnv, markSession, readAgentFile, readRecords, releaseLock, takeLock, unsent, type AgentFile } from './claudefiles.js';
import { readLog } from './claudelog.js';
import { reviewToolArgs } from './runner.js';

export const BUSY = 'It is working in the background, so stop it before opening its session here.';

/** The agent's own run, as Claude Code's full interface: its permissions, its model and, for a review, the queue it posts through. */
export function sessionArgs(file: AgentFile): string[] {
  const mode = file.permissions === 'ask' ? [] : ['--permission-mode', 'auto'];
  const tools = file.kind === 'review' ? reviewToolArgs() : [];
  return [...mode, ...launchArgs(file), ...tools, ...extraArgs(file), ...pluginArgs(), '--resume', file.id];
}

/**
 * Runs in the app's terminal, holding the agent's lock so nothing starts it in the background meanwhile.
 * What was sent to it while the session was open goes once the session ends, unless it ended because the agent was stopped.
 */
export async function runSession(dir: string, bin = claudeBinary(), out: NodeJS.WritableStream = process.stdout): Promise<number> {
  const file = readAgentFile(dir);
  if (!file) {
    out.write('This agent is not recorded any more.\r\n');
    return 1;
  }
  if (!takeLock(dir)) {
    out.write(`${BUSY}\r\n`);
    return 1;
  }
  markSession(dir);
  let stopped = false;
  try {
    const child = spawn(bin, sessionArgs(file), { cwd: file.cwd, env: { ...childEnv(bin), ...launchEnv(file) }, stdio: 'inherit' });
    // Ctrl+C belongs to Claude Code; the terminal closing, or Stop, ends it.
    process.on('SIGINT', () => {});
    process.on('SIGHUP', () => child.kill('SIGHUP'));
    process.on('SIGTERM', () => {
      stopped = true;
      child.kill('SIGTERM');
    });
    return await new Promise<number>((resolve) => {
      child.on('error', (err) => {
        out.write(`Claude Code could not start: ${err.message}\r\n`);
        resolve(1);
      });
      child.on('close', (code) => resolve(code ?? 1));
    });
  } finally {
    clearSession(dir);
    releaseLock(dir);
    if (!stopped && unsent(dir, readLog(readRecords(dir)).sent).length > 0) startRunner(dir);
  }
}
