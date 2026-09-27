import { describe, expect, it, vi } from 'vitest';
import { createOptInWriter } from './optInWriter';

const USER = 'usr000000000001';
const FLAG_ID = 'flg000000000001';
const OVERRIDE_ID = 'ovr000000000001';

class NotFoundError extends Error {
  status = 404;
}

function createFakePb(options: { existingOverrideId?: string } = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  return {
    calls,
    pb: {
      filter: (raw: string, params: Record<string, unknown>) =>
        raw.replace(/\{:(\w+)\}/g, (_, name: string) => JSON.stringify(params[name])),
      collection(name: 'feature_flags' | 'user_feature_flags') {
        return {
          getFirstListItem: async (filter: string) => {
            calls.push({ method: `${name}.getFirstListItem`, args: [filter] });
            if (name === 'feature_flags') return { id: FLAG_ID };
            if (options.existingOverrideId) return { id: options.existingOverrideId };
            throw new NotFoundError('not found');
          },
          create: async (body: Record<string, unknown>) => {
            calls.push({ method: `${name}.create`, args: [body] });
            return { id: OVERRIDE_ID, ...body };
          },
          update: async (id: string, body: Record<string, unknown>) => {
            calls.push({ method: `${name}.update`, args: [id, body] });
            return { id, ...body };
          },
          delete: async (id: string) => {
            calls.push({ method: `${name}.delete`, args: [id] });
          }
        };
      }
    } as unknown as import('pocketbase').default
  };
}

describe('createOptInWriter', () => {
  it('setOverride creates a new override when none exists yet', async () => {
    const { pb, calls } = createFakePb();
    const writer = createOptInWriter(pb, USER);

    await writer.setOverride('view.kanban', true);

    expect(calls).toEqual([
      { method: 'feature_flags.getFirstListItem', args: [expect.any(String)] },
      { method: 'user_feature_flags.getFirstListItem', args: [expect.any(String)] },
      {
        method: 'user_feature_flags.create',
        args: [{ user: USER, flag: FLAG_ID, enabled: true }]
      }
    ]);
  });

  it('setOverride updates an existing override in place', async () => {
    const { pb, calls } = createFakePb({ existingOverrideId: OVERRIDE_ID });
    const writer = createOptInWriter(pb, USER);

    await writer.setOverride('view.kanban', false);

    expect(calls.at(-1)).toEqual({
      method: 'user_feature_flags.update',
      args: [OVERRIDE_ID, { enabled: false }]
    });
  });

  it('clearOverride deletes an existing override', async () => {
    const { pb, calls } = createFakePb({ existingOverrideId: OVERRIDE_ID });
    const writer = createOptInWriter(pb, USER);

    await writer.clearOverride('view.kanban');

    expect(calls.at(-1)).toEqual({
      method: 'user_feature_flags.delete',
      args: [OVERRIDE_ID]
    });
  });

  it('clearOverride is a no-op when there is no override to begin with', async () => {
    const { pb, calls } = createFakePb();
    const writer = createOptInWriter(pb, USER);

    await expect(writer.clearOverride('view.kanban')).resolves.toBeUndefined();
    expect(calls.some(c => c.method === 'user_feature_flags.delete')).toBe(false);
  });

  it('propagates a rejection (e.g. the server refusing an admin-only flag)', async () => {
    const { pb } = createFakePb();
    const failingPb = {
      ...pb,
      collection: (name: 'feature_flags' | 'user_feature_flags') => {
        if (name === 'feature_flags') return pb.collection(name);
        return {
          getFirstListItem: pb.collection(name).getFirstListItem,
          create: vi.fn(async () => {
            throw new Error('403: refused');
          }),
          update: pb.collection(name).update,
          delete: pb.collection(name).delete
        };
      }
    } as unknown as import('pocketbase').default;
    const writer = createOptInWriter(failingPb, USER);

    await expect(writer.setOverride('view.kanban', true)).rejects.toThrow('403: refused');
  });
});
