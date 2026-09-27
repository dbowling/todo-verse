// Renders every story from the built Storybook (`storybook-static/`) in headless Chromium and fails if any
// story errors: a render or play-function exception, an uncaught page error, or a console.error. This is
// what Chromatic sees, which `npm test` (the Vitest storybook project, run against the dev server with
// its own setup files) can miss (ROADMAP Q1).
//
// Usage: npm run build-storybook && node scripts/check-storybook-build.mjs [storybook-static]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const root = process.argv[2] ?? 'storybook-static';
const timeoutMs = 15_000;
const concurrency = 4;

const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2'
};

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(
    /^(\.\.[/\\])+/,
    ''
  );
  try {
    const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const index = JSON.parse(await readFile(join(root, 'index.json'), 'utf8'));
const stories = Object.values(index.entries).filter(e => e.type === 'story');

const browser = await chromium.launch();
const failures = [];

const settled = page =>
  page
    .waitForFunction(
      () => {
        const phase = window.__STORYBOOK_PREVIEW__?.currentRender?.phase;
        return ['completed', 'errored', 'aborted', 'finished'].includes(phase) ? phase : false;
      },
      null,
      { timeout: timeoutMs }
    )
    .then(h => h.jsonValue());

// A story's `globals.viewport` only resizes the page when the host does it (the Vitest addon and Chromatic
// both do), so mirror that: read the story's viewport after a first render, resize, and render again.
const storyViewport = page =>
  page.evaluate(() => {
    const story = window.__STORYBOOK_PREVIEW__?.currentRender?.story;
    const key = story?.storyGlobals?.viewport?.value;
    const styles = key && story.parameters?.viewport?.options?.[key]?.styles;
    return styles
      ? { width: parseInt(styles.width, 10), height: parseInt(styles.height, 10) }
      : null;
  });

async function check(story) {
  const page = await browser.newPage();
  let errors = [];
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  try {
    await page.goto(`${base}/iframe.html?id=${story.id}&viewMode=story`);
    let phase = await settled(page);
    const viewport = await storyViewport(page);
    if (viewport) {
      errors = [];
      await page.setViewportSize(viewport);
      await page.reload();
      phase = await settled(page);
    }
    if (phase !== 'completed' && phase !== 'finished') errors.push(`render phase: ${phase}`);
    const errorDisplay = await page.evaluate(() =>
      document.body.classList.contains('sb-show-errordisplay')
        ? document.querySelector('#error-message')?.textContent?.trim() || 'error display shown'
        : null
    );
    if (errorDisplay) errors.push(`error display: ${errorDisplay}`);
  } catch (err) {
    errors.push(`timeout/exception: ${err.message.split('\n')[0]}`);
  } finally {
    await page.close();
  }
  if (errors.length) failures.push({ id: story.id, errors });
}

const queue = [...stories];
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (queue.length) await check(queue.shift());
  })
);

await browser.close();
server.close();

for (const f of failures) {
  console.error(`✗ ${f.id}`);
  for (const e of [...new Set(f.errors)]) console.error(`    ${e}`);
}
console.log(
  `${stories.length - failures.length}/${stories.length} stories rendered cleanly from ${root}`
);
process.exit(failures.length ? 1 : 0);
