const OTHER_TERMINAL = /^(TERM_PROGRAM|TERM_PROGRAM_VERSION|TERM_SESSION_ID|ITERM_\w+|LC_TERMINAL\w*)$/;

// Left by the terminal the app was started from, these would describe a terminal Claude Code is not in.
export function terminalEnv(env) {
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !OTHER_TERMINAL.test(name)));
  return { ...kept, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: kept.LANG || 'en_GB.UTF-8' };
}
