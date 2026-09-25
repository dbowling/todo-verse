import { describe, expect, it, vi } from 'vitest';
import { createInbound } from './inbound';
import type { TasksResponse } from './pb-types';

function task(id: string): TasksResponse {
  return { id, name: `task ${id}` } as unknown as TasksResponse;
}

function fakePb() {
  const collectionHandlers = new Map<string, (e: { record: unknown }) => void>();
  let connectHandler: ((e: { clientId: string }) => void) | null = null;
  return {
    pb: {
      realtime: {
        subscribe: async (_topic: string, cb: (e: { clientId: string }) => void) => {
          connectHandler = cb;
          return async () => {
            connectHandler = null;
          };
        }
      },
      collection: (name: string) => ({
        subscribe: async (_topic: string, cb: (e: { record: unknown }) => void) => {
          collectionHandlers.set(name, cb);
          return async () => {
            collectionHandlers.delete(name);
          };
        }
      })
    } as unknown as import('pocketbase').default,
    fireConnect(clientId = 'c1') {
      connectHandler?.({ clientId });
    },
    fireRecord(collection: string, record: unknown) {
      collectionHandlers.get(collection)?.({ record });
    },
    isSubscribed(collection: string) {
      return collectionHandlers.has(collection);
    }
  };
}

describe('createInbound', () => {
  it('subscribes to every collection and PB_CONNECT, applying events immediately by default', async () => {
    const { pb, fireRecord, fireConnect, isSubscribed } = fakePb();
    const applyRecord = vi.fn();
    const onConnect = vi.fn();
    const inbound = createInbound({ pb, applyRecord, onConnect });
    await inbound.start();

    expect(isSubscribed('tasks')).toBe(true);
    expect(isSubscribed('projects')).toBe(true);
    expect(isSubscribed('tags')).toBe(true);

    fireConnect('c1');
    expect(onConnect).toHaveBeenCalledWith('c1');

    const record = task('t1');
    fireRecord('tasks', record);
    expect(applyRecord).toHaveBeenCalledWith('tasks', record);
  });

  it('buffers events during a resync and replays them, in arrival order, once resumed', async () => {
    const { pb, fireRecord } = fakePb();
    const applied: string[] = [];
    const inbound = createInbound({
      pb,
      applyRecord: (_c, record) => applied.push((record as { id: string }).id),
      onConnect: () => {}
    });
    await inbound.start();

    inbound.pauseForResync();
    fireRecord('tasks', task('t1'));
    fireRecord('tasks', task('t2'));
    fireRecord('projects', task('p1'));
    expect(applied).toEqual([]);

    inbound.resumeAfterResync();
    expect(applied).toEqual(['t1', 't2', 'p1']);
  });

  it('stop() unsubscribes everything', async () => {
    const { pb, isSubscribed } = fakePb();
    const inbound = createInbound({ pb, applyRecord: vi.fn(), onConnect: vi.fn() });
    await inbound.start();
    await inbound.stop();
    expect(isSubscribed('tasks')).toBe(false);
  });
});
