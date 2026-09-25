import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { sampleData } from '../fixtures/sampleData';
import { ThingsProvider, useThings } from './index';
import type { DataChangeOrigin } from './ThingsProvider';
import type { ThingsData } from '../models/types';

// Interaction tests (B5b.2) for `ThingsProvider`'s `onDataChange` contract (SYNC_DESIGN.md §15): fired
// once per commit that actually changes `data`, for both local actions and `sync.*` remote actions, never
// on initial mount, and never when the reducer no-ops (`data` reference unchanged) — while `onLocalChange`
// keeps firing only for local actions, unchanged. No dedicated DOM/renderer test setup exists in this
// repo's `unit` vitest project (`environment: 'node'`, `src/**/*.test.ts` only) — React component
// behavior is tested here via Storybook `play` functions instead, the pattern already used across
// `src/components/**/*.stories.tsx`.

interface LogEntry {
  kind: 'local' | 'data';
  origin?: DataChangeOrigin;
  actionType?: string;
}

function Harness() {
  const { actions, data, sync } = useThings();

  return (
    <div>
      <button
        onClick={() => {
          actions.createTask();
        }}
      >
        Create local task
      </button>
      <button
        onClick={() => {
          const [first] = data.tasks;
          if (first) {
            sync.applyRemoteUpsert({
              collection: 'tasks',
              record: { ...first, name: 'renamed remotely' }
            });
          }
        }}
      >
        Apply remote upsert
      </button>
      <button onClick={() => actions.reorderItems([])}>No-op action</button>
    </div>
  );
}

function ProviderWithLog({ initialData }: { initialData: ThingsData }) {
  const [log, setLog] = useState<LogEntry[]>([]);

  return (
    <div>
      <div data-testid="log">{JSON.stringify(log)}</div>
      <ThingsProvider
        initialData={initialData}
        onLocalChange={event =>
          setLog(prev => [...prev, { kind: 'local', actionType: event.action.type }])
        }
        onDataChange={(_data, origin) => setLog(prev => [...prev, { kind: 'data', origin }])}
      >
        <Harness />
      </ThingsProvider>
    </div>
  );
}

const meta: Meta<typeof ProviderWithLog> = {
  title: 'State/ThingsProvider',
  component: ProviderWithLog,
  parameters: { layout: 'fullscreen' }
};

export default meta;

type Story = StoryObj<typeof ProviderWithLog>;

function readLog(canvas: ReturnType<typeof within>): LogEntry[] {
  return JSON.parse(canvas.getByTestId('log').textContent ?? '[]');
}

export const OnDataChangeContract: Story = {
  args: { initialData: sampleData },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // Never fires on the initial mount.
    expect(readLog(canvas)).toEqual([]);

    // A local action fires both onLocalChange and onDataChange('local'), in that commit's effect.
    (await canvas.findByText('Create local task')).click();
    await waitFor(() =>
      expect(readLog(canvas)).toEqual([
        { kind: 'local', actionType: 'CREATE_TASK' },
        { kind: 'data', origin: 'local' }
      ])
    );

    // A remote (sync.*) action fires only onDataChange('remote') — never onLocalChange, so it can't echo.
    (await canvas.findByText('Apply remote upsert')).click();
    await waitFor(() =>
      expect(readLog(canvas)).toEqual([
        { kind: 'local', actionType: 'CREATE_TASK' },
        { kind: 'data', origin: 'local' },
        { kind: 'data', origin: 'remote' }
      ])
    );

    // A no-op action (reducer returns the same `data` reference — an empty reorder) fires neither. There
    // is nothing to `waitFor` here (a no-op produces no visible change), so this asserts immediately —
    // any wrongly-fired event would already be in the log from the synchronous effect flush above.
    (await canvas.findByText('No-op action')).click();
    expect(readLog(canvas)).toEqual([
      { kind: 'local', actionType: 'CREATE_TASK' },
      { kind: 'data', origin: 'local' },
      { kind: 'data', origin: 'remote' }
    ]);
  }
};
