import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { LocalChangeEvent } from '../../state';
import { ThingsProvider } from '../../state';
import { sampleData } from '../../fixtures/sampleData';
import { ThingsApp } from './ThingsApp';

// Renders the real `ThingsApp`, but wrapped in its own `<ThingsProvider onLocalChange={...}>` (nested
// inside the global Storybook decorator's provider — the inner one is what components actually see) so
// every local action's `diffThingsData` output can be inspected live. This is the story a future
// PocketBase adapter's author would use to sanity-check what it'll be asked to persist: try editing a
// task, dragging it to reorder, completing it, creating a tag, etc., and watch the log.

interface LogEntry {
  id: number;
  actionType: string;
  changes: LocalChangeEvent['changes'];
}

function SyncLogDemo() {
  const [log, setLog] = useState<LogEntry[]>([]);
  const [nextId, setNextId] = useState(1);

  function handleLocalChange(event: LocalChangeEvent) {
    setLog(prev =>
      [{ id: nextId, actionType: event.action.type, changes: event.changes }, ...prev].slice(0, 50)
    );
    setNextId(id => id + 1);
  }

  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <div style={{ flex: '1 1 auto', minWidth: 0 }}>
        <ThingsProvider
          initialData={sampleData}
          initialView="inbox"
          onLocalChange={handleLocalChange}
        >
          <ThingsApp />
        </ThingsProvider>
      </div>

      <div
        style={{
          flex: '0 0 380px',
          overflowY: 'auto',
          borderLeft: '1px solid #ddd',
          padding: '12px',
          fontFamily: 'monospace',
          fontSize: '12px',
          background: '#fafafa'
        }}
      >
        <div style={{ fontWeight: 'bold', marginBottom: '8px' }}>
          onLocalChange log ({log.length})
        </div>

        {log.length === 0 && (
          <div style={{ color: '#888' }}>Edit something in the app to see diffs here.</div>
        )}

        {log.map(entry => (
          <div
            key={entry.id}
            style={{ marginBottom: '10px', paddingBottom: '10px', borderBottom: '1px dashed #ccc' }}
          >
            <div style={{ fontWeight: 'bold' }}>{entry.actionType}</div>
            {entry.changes.map((change, index) => (
              <div key={index} style={{ paddingLeft: '8px' }}>
                <span style={{ color: '#0a7' }}>{change.op}</span> {change.collection}/
                {change.id.slice(0, 8)}
                {change.fields && (
                  <pre style={{ margin: '2px 0 0 0', whiteSpace: 'pre-wrap' }}>
                    {JSON.stringify(change.fields, null, 0)}
                  </pre>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const meta: Meta<typeof SyncLogDemo> = {
  title: 'App/ThingsApp',
  component: SyncLogDemo,
  parameters: { layout: 'fullscreen' }
};

export default meta;

type Story = StoryObj<typeof SyncLogDemo>;

export const SyncLog: Story = {};
