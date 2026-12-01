import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { E2E_DIR } from './env.mjs';

/** Fresh demo data for every run (set E2E_SKIP_SEED=1 to keep the current data). */
export default function globalSetup() {
  if (process.env.E2E_SKIP_SEED === '1') return;
  execFileSync(process.execPath, [path.join(E2E_DIR, 'scripts', 'seed-e2e.mjs')], { stdio: 'inherit' });
}
