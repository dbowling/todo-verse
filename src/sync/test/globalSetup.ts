// Vitest `globalSetup` for the `integration` project (vite.config.ts): builds the backend binary once, before
// any `*.int.test.ts` file starts, so a cold `go build` never counts against a test or hook timeout. The test
// files' own `startPbServer()` calls then find it in the cache (`backendBinary.ts`).

import { ensureBinaryBuilt } from './backendBinary';

export default function setup(): void {
  ensureBinaryBuilt();
}
