/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import path from 'node:path';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
const dirname = import.meta.dirname;

// Tauri sets this when running against a real device (see ROADMAP.md "Real iPhone").
// https://v2.tauri.app/start/frontend/vite/
const host = process.env.TAURI_DEV_HOST;

// More info at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon
export default defineConfig({
  plugins: [react(), svgr()],

  // Prevent Vite from obscuring Rust errors.
  clearScreen: false,

  // Tauri expects a fixed port and fails if it's occupied.
  server: {
    port: 5173,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421
        }
      : undefined,
    watch: {
      // Don't watch src-tauri, it causes Vite and Tauri to fight over reloads.
      ignored: ['**/src-tauri/**']
    }
  },
  preview: {
    port: 4173,
    strictPort: true
  },

  // Env variables Tauri exposes to the frontend (TAURI_ENV_PLATFORM etc), in addition to VITE_*.
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    // Tauri uses Chromium on Windows and WebKit elsewhere; build for the platform we're bundling for.
    // (safari13, the target the Tauri guide suggests, can't represent destructuring in this esbuild/rolldown
    // toolchain — safari15 is the oldest target that still round-trips it.)
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari15',
    // Don't minify for debug builds.
    minify: !process.env.TAURI_ENV_DEBUG ? ('esbuild' as const) : false,
    // Produce sourcemaps for debug builds.
    sourcemap: !!process.env.TAURI_ENV_DEBUG
  },

  test: {
    // With VITEST_TIMINGS_DIR set (CI, `mise run test:timings`), also write a JSON report per run for
    // scripts/test-timings.mjs, which lists the slowest tests.
    ...(process.env.VITEST_TIMINGS_DIR && {
      reporters: ['default', 'json'],
      outputFile: { json: path.join(process.env.VITEST_TIMINGS_DIR, `vitest-${process.pid}.json`) }
    }),
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          // Real-PocketBase tests are slow (a Go build plus a server per file); they live in `integration`.
          exclude: ['src/**/*.int.test.ts']
        }
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'node',
          include: ['src/**/*.int.test.ts'],
          // Builds the backend binary once, outside every test's timeout (a cold `go build` can take minutes).
          globalSetup: ['src/sync/test/globalSetup.ts']
        }
      },
      {
        extends: true,
        plugins: [
          // The plugin will run tests for the stories defined in your Storybook config
          // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
          storybookTest({
            configDir: path.join(dirname, '.storybook')
          })
        ],
        // The browser test server inherits the root strictPort (Tauri needs a strict 5173).
        // Let it fall back to another port when 63315 is taken, e.g. by a running Storybook's Vitest addon.
        server: { strictPort: false },
        test: {
          name: 'storybook',
          setupFiles: [path.join(dirname, 'src/test/motion-setup.ts')],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [
              {
                browser: 'chromium'
              }
            ]
          }
        }
      }
    ]
  }
});
