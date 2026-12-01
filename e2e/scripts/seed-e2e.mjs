/** Wipe and refill the local cmp_e2e database with the demo + academic seed data. */
import { spawnSync } from 'node:child_process';
import { assertLocalDb, serverEnv, SERVER_DIR } from './env.mjs';

assertLocalDb();
for (const script of ['src/seed/seed.js', 'src/seed/academic.js']) {
  const r = spawnSync(process.execPath, [script], { cwd: SERVER_DIR, env: { ...process.env, ...serverEnv }, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${script} failed (exit ${r.status})`);
}
