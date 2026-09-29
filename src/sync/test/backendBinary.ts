// Builds the backend binary that `pbServer.ts` starts, cached by a hash of its Go sources. Kept apart from
// `pbServer.ts` (no EventSource polyfill, no SDK) so `globalSetup.ts` can build it once, in the main Vitest
// process, before any `*.int.test.ts` file runs: a cold `go build` of PocketBase can take well over a
// minute, which would otherwise land inside the first test's hook timeout in every file at once.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// src/sync/test/backendBinary.ts -> repo root/backend.
export const BACKEND_DIR = join(HERE, '../../../backend');
const BUILD_CACHE_DIR = join(tmpdir(), 'toverse-pbserver-build-cache');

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
      'src/sync/test/backendBinary.ts needs a `go` toolchain on PATH to build the backend test binary ' +
        '(mise.toml installs Go 1.27 — run `mise install`, or via `mise run` so its shims are on PATH). ' +
        `\`go version\` failed: ${result.error?.message ?? result.stderr?.toString() ?? 'unknown error'}`
    );
  }
}

/** Returns the path to the cached backend binary, building it first if this source hash hasn't been built.
 * The build writes to a unique temp name and renames it into place, so a concurrent run (another worktree,
 * or a test file started without `globalSetup.ts`) never sees a half-written binary. */
export function ensureBinaryBuilt(): string {
  const hash = hashBackendSources();
  mkdirSync(BUILD_CACHE_DIR, { recursive: true });
  const exeSuffix = process.platform === 'win32' ? '.exe' : '';
  const binPath = join(BUILD_CACHE_DIR, `toverse-backend-${hash}${exeSuffix}`);
  if (existsSync(binPath)) return binPath;

  checkGoAvailable();
  const partialPath = `${binPath}.${process.pid}.partial${exeSuffix}`;
  const result = spawnSync('go', ['build', '-o', partialPath, '.'], { cwd: BACKEND_DIR });
  if (result.status !== 0) {
    rmSync(partialPath, { force: true });
    throw new Error(
      `failed to build the backend test binary (\`go build\` in ${BACKEND_DIR}): ` +
        (result.stderr?.toString() || result.error?.message || `exit code ${result.status}`)
    );
  }
  renameSync(partialPath, binPath);
  return binPath;
}
