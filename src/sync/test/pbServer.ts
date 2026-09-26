// Starts a real PocketBase server for integration tests (SYNC_DESIGN.md §17.2), independent of
// `mise run dev`/`mise run backend` and of other agents' worktrees: it builds the backend binary once per
// test run (cached by a hash of its Go sources, so repeated `npm test` runs in the same checkout skip the
// rebuild), starts it on a random free port with its own temp `--dir`, and creates users through the
// superuser API — never against the committed dev seed. `*.int.test.ts` files import this; see
// `src/sync/CLAUDE.md` for how they fit into `npm test`/`mise run check`.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type PocketBase from 'pocketbase';
import { generateId } from '../../state/id';
import { createClient } from '../client';

// The PocketBase SDK's `RealtimeService` needs a global `EventSource` (SYNC_DESIGN.md §9's realtime
// subscriptions), which Node doesn't provide outside browsers/edge runtimes — it's still experimental and
// only global behind a CLI flag even in recent Node (`--experimental-eventsource`), which vitest's worker
// pool has no clean way to forward. Polyfilling it here, once, before any `pb.collection(...).subscribe()`
// call can run, is what lets `*.int.test.ts` exercise `inbound.ts` against a real server at all.
if (typeof globalThis.EventSource === 'undefined') {
  const { EventSource } = await import('eventsource');
  (globalThis as { EventSource?: unknown }).EventSource = EventSource;
}

const HERE = dirname(fileURLToPath(import.meta.url));
// src/sync/test/pbServer.ts -> repo root/backend.
const BACKEND_DIR = join(HERE, '../../../backend');
const BUILD_CACHE_DIR = join(tmpdir(), 'toverse-pbserver-build-cache');
const TEST_PASSWORD = 'toverse-test-password';

function listGoSources(): string[] {
  const files: string[] = [];
  function walk(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      // `pb_data*` is gitignored, per-worktree, and can be large — never worth hashing (root CLAUDE.md's
      // "Paths not to read"), and any stray one here would make the cache key non-reproducible.
      if (entry.name.startsWith('pb_data')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.go')) {
        files.push(full);
      }
    }
  }
  walk(BACKEND_DIR);
  files.sort();
  return files;
}

/** Cache key for the built binary: every `backend/**\/*.go` file's path and contents, plus `go.sum` (so a
 * dependency bump also invalidates it). Order-independent (sorted paths) and content-addressed, so it's
 * stable across machines and safe to share the cache dir with other worktrees. */
function hashBackendSources(): string {
  const hash = createHash('sha256');
  for (const file of listGoSources()) {
    hash.update(file);
    hash.update(readFileSync(file));
  }
  hash.update(readFileSync(join(BACKEND_DIR, 'go.sum')));
  return hash.digest('hex').slice(0, 16);
}

function checkGoAvailable(): void {
  const result = spawnSync('go', ['version']);
  if (result.error || result.status !== 0) {
    throw new Error(
      'src/sync/test/pbServer.ts needs a `go` toolchain on PATH to build the backend test binary ' +
        '(mise.toml installs Go 1.27 — run `mise install`, or via `mise run` so its shims are on PATH). ' +
        `\`go version\` failed: ${result.error?.message ?? result.stderr?.toString() ?? 'unknown error'}`
    );
  }
}

function ensureBinaryBuilt(): string {
  checkGoAvailable();
  const hash = hashBackendSources();
  mkdirSync(BUILD_CACHE_DIR, { recursive: true });
  const exeSuffix = process.platform === 'win32' ? '.exe' : '';
  const binPath = join(BUILD_CACHE_DIR, `toverse-backend-${hash}${exeSuffix}`);
  if (!existsSync(binPath)) {
    const result = spawnSync('go', ['build', '-o', binPath, '.'], { cwd: BACKEND_DIR });
    if (result.status !== 0) {
      throw new Error(
        `failed to build the backend test binary (\`go build\` in ${BACKEND_DIR}): ` +
          (result.stderr?.toString() || result.error?.message || `exit code ${result.status}`)
      );
    }
  }
  return binPath;
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const { port } = address;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error('failed to allocate a free port')));
      }
    });
  });
}

async function waitForHealth(url: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(
    `PocketBase test server never became healthy at ${url}/api/health: ${String(lastError)}`
  );
}

export interface PbUser {
  id: string;
  email: string;
  password: string;
}

export interface PbServer {
  url: string;
  /** The temp `--dir` this server was started with (SQLite + files). Removed by `stop()`. */
  dir: string;
  /** Creates a plain (non-superuser) user directly through a superuser-authenticated client — never
   * against the committed dev seed (`src/sync/CLAUDE.md`). Each call gets a unique, random email. */
  createUser(emailPrefix?: string): Promise<PbUser>;
  /** A fresh client signed in as `user` (from `createUser`) — one `PocketBase` instance per call, so two
   * "devices" in a test never share auto-cancellation state or an auth store. */
  clientAs(user: PbUser): Promise<PocketBase>;
  /** A fresh superuser-authenticated client, for settings changes (rate limits, token duration — §17.2's
   * "where a test needs different limits") and admin-only assertions. */
  superuserClient(): Promise<PocketBase>;
  /** Stops the server process and removes its temp `--dir`. Safe to call more than once. */
  stop(): Promise<void>;
  /** Copies the live `--dir` (SQLite + files) to a new temp directory and returns its path — a snapshot
   * for `restoreDataDir` (SYNC_DESIGN.md §10.3's rollback / a `mise run reset` in dev). Caller owns
   * cleaning it up (`rmSync(path, { recursive: true, force: true })`); `stop()` does not track it. */
  snapshotDataDir(): string;
  /** Stops the running server, replaces the live `--dir`'s contents with `snapshotDir`'s, and restarts on
   * the *same* port (a small window where another process could grab it, acceptable in a test) — moving
   * the server backwards in time the way restoring a `pb_data` backup does. Resolves once the restarted
   * server passes its health check. */
  restoreDataDir(snapshotDir: string): Promise<void>;
  /** Kills the server process, leaving its `--dir` and port untouched — for a test that needs the server
   * genuinely unreachable for a while (B5b's realtime-retry scenario: an engine starting while the backend
   * is down) and then brought back exactly as it was, unlike `stop()` which also deletes `--dir`. Resolves
   * once the process has exited. Safe to call more than once. */
  kill(): Promise<void>;
  /** Restarts the server process on the same port against the same `--dir` after `kill()`. Resolves once
   * it passes its health check again. */
  restart(): Promise<void>;
}

/**
 * Starts a real PocketBase server: the backend binary (built/cached by `ensureBinaryBuilt`) on a random
 * free port with a fresh temp `--dir`. `serve` applies pending migrations itself
 * (`apis.Serve` → `app.RunAllMigrations()`, per `backend/CLAUDE.md`), so the schema is ready as soon as the
 * health check passes — no separate `migrate up` needed.
 */
export async function startPbServer(): Promise<PbServer> {
  const binPath = ensureBinaryBuilt();
  const port = await findFreePort();
  const dir = mkdtempSync(join(tmpdir(), 'toverse-pbdata-'));
  const url = `http://127.0.0.1:${port}`;

  const superEmail = `super-${generateId()}@toverse.test`;

  const upsert = spawnSync(binPath, [
    'superuser',
    'upsert',
    superEmail,
    TEST_PASSWORD,
    '--dir',
    dir
  ]);
  if (upsert.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(
      `failed to create the test superuser (\`${binPath} superuser upsert\`): ` +
        (upsert.stderr?.toString() || upsert.stdout?.toString() || `exit code ${upsert.status}`)
    );
  }

  const state: { child: ChildProcess; exited: boolean; stderrChunks: Buffer[] } = {
    child: null as unknown as ChildProcess,
    exited: true,
    stderrChunks: []
  };

  function spawnServe(): void {
    const child = spawn(binPath, ['serve', `--http=127.0.0.1:${port}`, '--dir', dir], {
      stdio: ['ignore', 'pipe', 'pipe']
    });
    state.child = child;
    state.exited = false;
    state.stderrChunks = [];
    child.stderr?.on('data', (chunk: Buffer) => state.stderrChunks.push(chunk));
    child.once('exit', () => {
      state.exited = true;
    });
  }

  async function killAndWait(): Promise<void> {
    if (state.exited) return;
    state.child.kill();
    await new Promise<void>(resolve => {
      if (state.exited) {
        resolve();
        return;
      }
      state.child.once('exit', () => resolve());
      // Don't hang a test run forever if the process is stuck.
      setTimeout(resolve, 2000);
    });
  }

  spawnServe();

  try {
    await waitForHealth(url);
  } catch (error) {
    await killAndWait();
    rmSync(dir, { recursive: true, force: true });
    throw new Error(
      `${(error as Error).message}\nserver stderr:\n${Buffer.concat(state.stderrChunks).toString()}`
    );
  }

  async function superuserClient(): Promise<PocketBase> {
    const pb = createClient({ baseUrl: url });
    await pb.collection('_superusers').authWithPassword(superEmail, TEST_PASSWORD);
    return pb;
  }

  async function createUser(emailPrefix = 'user'): Promise<PbUser> {
    const admin = await superuserClient();
    const email = `${emailPrefix}-${generateId()}@toverse.test`;
    const record = await admin.collection('users').create({
      email,
      password: TEST_PASSWORD,
      passwordConfirm: TEST_PASSWORD,
      verified: true
    });
    return { id: record.id, email, password: TEST_PASSWORD };
  }

  async function clientAs(user: PbUser): Promise<PocketBase> {
    const pb = createClient({ baseUrl: url });
    await pb.collection('users').authWithPassword(user.email, user.password);
    return pb;
  }

  async function stop(): Promise<void> {
    await killAndWait();
    rmSync(dir, { recursive: true, force: true });
  }

  function snapshotDataDir(): string {
    const snapshotDir = mkdtempSync(join(tmpdir(), 'toverse-pbdata-snapshot-'));
    cpSync(dir, snapshotDir, { recursive: true });
    return snapshotDir;
  }

  async function restoreDataDir(snapshotDir: string): Promise<void> {
    await killAndWait();
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    cpSync(snapshotDir, dir, { recursive: true });
    spawnServe();
    await waitForHealth(url);
  }

  async function kill(): Promise<void> {
    await killAndWait();
  }

  async function restart(): Promise<void> {
    spawnServe();
    await waitForHealth(url);
  }

  return {
    url,
    dir,
    createUser,
    clientAs,
    superuserClient,
    stop,
    snapshotDataDir,
    restoreDataDir,
    kill,
    restart
  };
}
