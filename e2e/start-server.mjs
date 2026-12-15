import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const parsedPort = Number(process.env.E2E_PORT);
const E2E_PORT = String(
  Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65_535
    ? parsedPort
    : 3100
);
const E2E_DB_PATH = path.join(ROOT, 'data', `e2e-${E2E_PORT}.db`);

function cleanupDbFiles() {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = `${E2E_DB_PATH}${suffix}`;
    try {
      if (fs.existsSync(file)) {
        fs.rmSync(file, { force: true });
      }
    } catch {
      // Ignore best-effort cleanup errors during forced termination
    }
  }
}

cleanupDbFiles();

const sharedEnv = {
  ...process.env,
  // Intentional single space prevents @next/env from loading .env.local's
  // TURSO_DATABASE_URL while src/lib/db.ts trims it to empty and uses SQLite.
  TURSO_DATABASE_URL: ' ',
  TURSO_AUTH_TOKEN: '',
  // Clear ambient VERCEL=1 (e.g. from `vercel env pull`) so fail-fast does not trigger.
  VERCEL: '',
  NODE_ENV: 'production',
  LOCAL_SQLITE_PATH: E2E_DB_PATH,
};

if (process.env.E2E_SKIP_BUILD !== '1') {
  execSync('pnpm build', {
    cwd: ROOT,
    stdio: 'inherit',
    env: sharedEnv,
  });
}

// Spawn Next.js directly (no `pnpm exec` wrapper) so SIGTERM propagates cleanly.
const nextBin = require.resolve('next/dist/bin/next');
const child = spawn(
  process.execPath,
  [nextBin, 'start', '-H', '127.0.0.1', '-p', E2E_PORT],
  {
    cwd: ROOT,
    stdio: 'inherit',
    env: sharedEnv,
  }
);

let shutdownExitCode = null;
let forceKillTimer = null;

function requestShutdown(signal, exitCode) {
  if (shutdownExitCode !== null) return;
  shutdownExitCode = exitCode;

  if (child.exitCode === null && !child.killed) {
    child.kill(signal);
    forceKillTimer = setTimeout(() => {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }, 3_000);
    forceKillTimer.unref();
  } else {
    cleanupDbFiles();
    process.exit(exitCode);
  }
}

process.on('SIGINT', () => requestShutdown('SIGINT', 130));
process.on('SIGTERM', () => requestShutdown('SIGTERM', 143));

child.on('exit', (code, signal) => {
  if (forceKillTimer) {
    clearTimeout(forceKillTimer);
    forceKillTimer = null;
  }
  cleanupDbFiles();

  if (shutdownExitCode !== null) {
    process.exit(shutdownExitCode);
  }
  if (code === null && signal) {
    process.exit(1);
  }
  process.exit(code ?? 0);
});
