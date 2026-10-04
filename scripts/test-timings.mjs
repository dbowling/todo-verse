#!/usr/bin/env node
// Reports the slowest Vitest test files and tests, from the JSON reports Vitest writes when
// VITEST_TIMINGS_DIR is set (vite.config.ts). CI appends this to the job summary on every run; locally,
// `mise run test:timings` runs every project and prints it. Use it to spot slow, low-value tests worth
// speeding up, moving to a slower tier, or deleting (see "Test tiers" in the Developer Guide's Commands page).
//
//   node scripts/test-timings.mjs [dir] [--top N]

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const topIndex = args.indexOf('--top');
const top = topIndex === -1 ? 15 : Number(args[topIndex + 1]);
const dir = args.find((arg, i) => !arg.startsWith('--') && i !== topIndex + 1) ?? 'test-results';

if (!existsSync(dir)) {
  console.log(`No Vitest timing reports in \`${dir}\`.`);
  process.exit(0);
}

const files = [];
const tests = [];
for (const name of readdirSync(dir).filter(n => n.endsWith('.json'))) {
  const report = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
  for (const file of report.testResults ?? []) {
    const relative = path.relative(process.cwd(), file.name);
    files.push({
      name: relative,
      ms: (file.endTime ?? 0) - (file.startTime ?? 0),
      count: file.assertionResults.length
    });
    for (const test of file.assertionResults) {
      tests.push({ name: `${relative} › ${test.fullName}`, ms: test.duration ?? 0 });
    }
  }
}

const seconds = ms => `${(ms / 1000).toFixed(1)}s`;
const escape = text => text.replaceAll('|', '\\|');
const total = files.reduce((sum, file) => sum + file.ms, 0);

console.log(`### Slowest tests\n`);
console.log(
  `${tests.length} tests in ${files.length} files, ${seconds(total)} of file time in total.\n`
);
console.log(`| Test file | Tests | Time |\n| --- | --: | --: |`);
for (const file of files.sort((a, b) => b.ms - a.ms).slice(0, top)) {
  console.log(`| ${escape(file.name)} | ${file.count} | ${seconds(file.ms)} |`);
}
console.log(`\n| Test | Time |\n| --- | --: |`);
for (const test of tests.sort((a, b) => b.ms - a.ms).slice(0, top)) {
  console.log(`| ${escape(test.name)} | ${seconds(test.ms)} |`);
}
