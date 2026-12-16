import { runSession } from './agents/session.js';

process.exitCode = await runSession(process.argv[2] ?? '');
