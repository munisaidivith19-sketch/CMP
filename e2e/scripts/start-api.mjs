import { spawn } from 'node:child_process';
import { assertLocalDb, serverEnv, SERVER_DIR } from './env.mjs';

assertLocalDb();
const child = spawn(process.execPath, ['src/server.js'], { cwd: SERVER_DIR, env: { ...process.env, ...serverEnv }, stdio: 'inherit' });
const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
