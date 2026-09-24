#!/usr/bin/env node
// PostToolUse hook (Edit|Write|MultiEdit): formats the file that was just
// edited with the project's local Prettier, so agents don't have to
// remember to run `npm run format`. Must never fail the tool call it
// hooks: always exit 0.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const raw = readStdin();
  if (!raw.trim()) return;

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return; // not our concern — don't fail the tool call over malformed hook input
  }

  const filePath = payload?.tool_input?.file_path;
  if (!filePath || typeof filePath !== 'string') return;

  const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(projectDir, filePath);

  let realProjectDir;
  let realPath;
  try {
    realProjectDir = realpathSync(projectDir);
  } catch {
    return;
  }

  if (!existsSync(absPath)) return;

  try {
    realPath = realpathSync(absPath);
  } catch {
    return;
  }

  const rel = path.relative(realProjectDir, realPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return; // outside the project — don't touch it
  }

  const prettierBin = path.join(realProjectDir, 'node_modules', '.bin', 'prettier');
  if (!existsSync(prettierBin)) return;

  const result = spawnSync(
    prettierBin,
    ['--write', '--ignore-unknown', '--log-level=warn', realPath],
    {
      cwd: realProjectDir,
      stdio: ['ignore', 'ignore', 'pipe']
    }
  );

  if (result.error) {
    process.stderr.write(`format.mjs: failed to run prettier: ${result.error.message}\n`);
  } else if (result.status !== 0 && result.stderr?.length) {
    process.stderr.write(
      `format.mjs: prettier exited ${result.status}: ${result.stderr.toString()}\n`
    );
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`format.mjs: unexpected error: ${err?.message ?? err}\n`);
}

process.exit(0);
