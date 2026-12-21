import { describe, expect, it } from 'vitest';
import { MemoryStore } from './storage/memory';
import { syncKey } from './storage/types';
import type { KeyValueStore } from './storage/types';
import { Outbox, QuarantineStore } from './outbox';
import type { WireChange } from './types';

const USER = 'usr000000000001';
const NOW = new Date('2026-02-01T12:00:00.000Z');

function change(
  overrides: Partial<WireChange> & Pick<WireChange, 'collection' | 'op' | 'id'>
): WireChange {
  return { fields: {}, ...overrides } as WireChange;
}

describe('Outbox.open', () => {
  it('starts empty when nothing is stored', async () => {
    const { outbox, unmigratable } = await Outbox.open(new MemoryStore(), USER);
    expect(unmigratable).toBeNull();
    expect(outbox.size).toBe(0);
  });

  it('reopening restores units and nextSeq', async () => {
    const store = new MemoryStore();
    const { outbox: first } = await Outbox.open(store, USER);
    await first.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't1' })],
      NOW
    );
    await first.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't2' })],
      NOW
    );

    const { outbox: reopened, unmigratable } = await Outbox.open(store, USER);
    expect(unmigratable).toBeNull();
    expect(reopened.units().map(u => u.seq)).toEqual([1, 2]);

    const third = await reopened.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't3' })],
      NOW
    );
    expect(third!.seq).toBe(3);
  });

  it('an unmigratable stored value is returned for quarantine, not dropped', async () => {
    const store = new MemoryStore();
    await store.set(syncKey(USER, 'outbox'), { garbage: true });

    const { outbox, unmigratable } = await Outbox.open(store, USER);
    expect(outbox.size).toBe(0);
    expect(unmigratable).toEqual({ garbage: true });

    // the caller quarantines it
    const quarantine = new QuarantineStore(store, USER);
    await quarantine.addRaw(
      unmigratable,
      { kind: 'permanent', status: 0, message: 'bad shape' },
      NOW
    );
    const entries = await quarantine.list();
    expect(entries).toHaveLength(1);
  });

  it('per-user namespaces do not mix', async () => {
    const store = new MemoryStore();
    const { outbox: a } = await Outbox.open(store, 'userA');
    await a.enqueue('CREATE_TAG', [change({ collection: 'tags', op: 'create', id: 't1' })], NOW);

    const { outbox: b } = await Outbox.open(store, 'userB');
    expect(b.size).toBe(0);
  });
});

describe('Outbox.enqueue', () => {
  it('awaits the store write before resolving', async () => {
    let resolveSet!: () => void;
    const gate = new Promise<void>(resolve => {
      resolveSet = resolve;
    });
    const inner = new MemoryStore();
    const controllable: KeyValueStore = {
      get: (...args) => inner.get(...args),
      keys: (...args) => inner.keys(...args),
      delete: (...args) => inner.delete(...args),
      set: async (...args) => {
        await gate;
        return inner.set(...args);
      }
    };

    const { outbox } = await Outbox.open(controllable, USER);
    let enqueued = false;
    const promise = outbox
      .enqueue('CREATE_TAG', [change({ collection: 'tags', op: 'create', id: 't1' })], NOW)
      .then(() => {
        enqueued = true;
      });

    // the write hasn't completed yet — enqueue must not have resolved
    await Promise.resolve();
    await Promise.resolve();
    expect(enqueued).toBe(false);

    resolveSet();
    await promise;
    expect(enqueued).toBe(true);
  });

  it('an empty changes list is not enqueued', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    const result = await outbox.enqueue('SET_ITEM_NAME', [], NOW);
    expect(result).toBeNull();
    expect(outbox.size).toBe(0);
  });
});

describe('Outbox.confirm', () => {
  it('removes a whole unit', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    const unit = await outbox.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't1' })],
      NOW
    );
    await outbox.confirm([{ seq: unit!.seq }]);
    expect(outbox.size).toBe(0);
  });

  it('removes only the covered records of a split unit', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    const unit = await outbox.enqueue(
      'BULK',
      [
        change({ collection: 'tasks', op: 'update', id: 'a', fields: { name: 'A' } }),
        change({ collection: 'tasks', op: 'update', id: 'b', fields: { name: 'B' } })
      ],
      NOW
    );
    await outbox.confirm([{ seq: unit!.seq, ids: ['tasks/a'] }]);
    expect(outbox.size).toBe(1);
    expect(outbox.units()[0].changes).toHaveLength(1);
    expect(outbox.units()[0].changes[0].id).toBe('b');
  });

  it('removes the unit once its last covered record is confirmed', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    const unit = await outbox.enqueue(
      'BULK',
      [change({ collection: 'tasks', op: 'update', id: 'a', fields: { name: 'A' } })],
      NOW
    );
    await outbox.confirm([{ seq: unit!.seq, ids: ['tasks/a'] }]);
    expect(outbox.size).toBe(0);
  });
});

describe('Outbox.recordFailure / take / requeue', () => {
  it('recordFailure increments attempts and stores the error', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    const unit = await outbox.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't1' })],
      NOW
    );
    const error = { kind: 'network' as const, status: 0, message: 'offline' };
    await outbox.recordFailure(unit!.seq, error);
    expect(outbox.units()[0].attempts).toBe(1);
    expect(outbox.units()[0].lastError).toEqual(error);
  });

  it('take removes and returns a unit', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    const unit = await outbox.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't1' })],
      NOW
    );
    const taken = await outbox.take(unit!.seq);
    expect(taken!.seq).toBe(unit!.seq);
    expect(outbox.size).toBe(0);
  });

  it('requeue appends at the end with a fresh seq and reset attempts', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    const unit = await outbox.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't1' })],
      NOW
    );
    await outbox.recordFailure(unit!.seq, { kind: 'permanent', status: 400, message: 'nope' });
    const taken = await outbox.take(unit!.seq);
    const requeued = await outbox.requeue(taken!);
    expect(requeued.seq).not.toBe(unit!.seq);
    expect(requeued.attempts).toBe(0);
    expect(requeued.lastError).toBeUndefined();
    expect(outbox.size).toBe(1);
  });
});

describe('Outbox.rewriteTag (§12)', () => {
  it('drops the create for localId and rewrites tags fields, deduping', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 'localTag' })],
      NOW
    );
    await outbox.enqueue(
      'SET_ITEM_TAGS',
      [
        change({
          collection: 'tasks',
          op: 'update',
          id: 'tsk1',
          fields: { tags: ['existingTag', 'localTag'] }
        })
      ],
      NOW
    );

    const changed = await outbox.rewriteTag('localTag', 'existingTag');
    expect(changed).toBe(true);

    const units = outbox.units();
    expect(units).toHaveLength(1);
    expect(units[0].changes[0].fields.tags).toEqual(['existingTag']);
  });

  it('a unit left with no changes after rewrite is removed', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 'localTag' })],
      NOW
    );

    const changed = await outbox.rewriteTag('localTag', 'existingTag');
    expect(changed).toBe(true);
    expect(outbox.size).toBe(0);
  });

  it('is persisted before resolving (durable rewrite)', async () => {
    const store = new MemoryStore();
    const { outbox } = await Outbox.open(store, USER);
    await outbox.enqueue(
      'SET_ITEM_TAGS',
      [change({ collection: 'tasks', op: 'update', id: 'tsk1', fields: { tags: ['localTag'] } })],
      NOW
    );
    await outbox.rewriteTag('localTag', 'existingTag');

    const { outbox: reopened } = await Outbox.open(store, USER);
    expect(reopened.units()[0].changes[0].fields.tags).toEqual(['existingTag']);
  });

  it('returns false when localId is not referenced anywhere', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'SET_ITEM_TAGS',
      [change({ collection: 'tasks', op: 'update', id: 'tsk1', fields: { tags: ['other'] } })],
      NOW
    );
    const changed = await outbox.rewriteTag('localTag', 'existingTag');
    expect(changed).toBe(false);
    expect(outbox.units()[0].changes[0].fields.tags).toEqual(['other']);
  });
});

describe('Outbox.rewriteTag: areas (AF7)', () => {
  it('moves a pending project areaOrder key to the survivor, keeping an existing survivor key', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'REORDER_AREA_PROJECTS',
      [
        change({
          collection: 'projects',
          op: 'update',
          id: 'p1',
          fields: { areaOrder: { localTag: 'a3', other: 'a1' } }
        }),
        change({
          collection: 'projects',
          op: 'update',
          id: 'p2',
          fields: { areaOrder: { localTag: 'a4', existingTag: 'a9' } }
        }),
        change({ collection: 'projects', op: 'update', id: 'p3', fields: { areaOrder: {} } })
      ],
      NOW
    );

    expect(await outbox.rewriteTag('localTag', 'existingTag', true)).toBe(true);
    const [p1, p2, p3] = outbox.units()[0].changes;
    expect(p1.fields.areaOrder).toEqual({ other: 'a1', existingTag: 'a3' });
    expect(p2.fields.areaOrder).toEqual({ existingTag: 'a9' });
    expect(p3.fields.areaOrder).toEqual({});
  });

  it('turns a dropped area create into one update of the survivor when it is not an area', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'CREATE_AREA',
      [
        change({
          collection: 'tags',
          op: 'create',
          id: 'localTag',
          fields: { name: 'Work', isArea: true, areaOrder: 'a2' }
        })
      ],
      NOW
    );
    await outbox.enqueue(
      'SET_TAG_NAME',
      [change({ collection: 'tags', op: 'update', id: 'localTag', fields: { name: 'Work!' } })],
      NOW
    );

    expect(await outbox.rewriteTag('localTag', 'existingTag', false)).toBe(true);
    const units = outbox.units();
    expect(units).toHaveLength(1);
    expect(units[0].changes).toEqual([
      {
        collection: 'tags',
        op: 'update',
        id: 'existingTag',
        fields: { isArea: true, areaOrder: 'a2' }
      }
    ]);
  });

  it('sends nothing extra when the survivor is already an area, or the dropped tag was not one', async () => {
    for (const [fields, winnerIsArea] of [
      [{ name: 'Work', isArea: true, areaOrder: 'a2' }, true],
      [{ name: 'Work', isArea: false, areaOrder: '' }, false]
    ] as const) {
      const { outbox } = await Outbox.open(new MemoryStore(), USER);
      await outbox.enqueue(
        'CREATE_TAG',
        [change({ collection: 'tags', op: 'create', id: 'localTag', fields: { ...fields } })],
        NOW
      );
      await outbox.rewriteTag('localTag', 'existingTag', winnerIsArea);
      expect(outbox.size).toBe(0);
    }
  });

  it('a promotion queued after the create still carries the area flag over (later wins per field)', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'CREATE_TAG',
      [
        change({
          collection: 'tags',
          op: 'create',
          id: 'localTag',
          fields: { name: 'Work', isArea: false, areaOrder: '' }
        })
      ],
      NOW
    );
    await outbox.enqueue(
      'SET_TAG_IS_AREA',
      [
        change({
          collection: 'tags',
          op: 'update',
          id: 'localTag',
          fields: { isArea: true, areaOrder: 'a7' }
        })
      ],
      NOW
    );
    await outbox.rewriteTag('localTag', 'existingTag', false);
    const changes = outbox.units().flatMap(u => u.changes);
    expect(changes).toEqual([
      {
        collection: 'tags',
        op: 'update',
        id: 'existingTag',
        fields: { isArea: true, areaOrder: 'a7' }
      }
    ]);
  });
});

describe('Outbox.pending / pendingKeys', () => {
  it('merges fields across units, later wins, and reports create/tombstone', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'CREATE_TASK',
      [
        change({
          collection: 'tasks',
          op: 'create',
          id: 't1',
          fields: { name: 'first', order: 'a0' }
        })
      ],
      NOW
    );
    await outbox.enqueue(
      'SET_ITEM_NAME',
      [change({ collection: 'tasks', op: 'update', id: 't1', fields: { name: 'second' } })],
      NOW
    );

    const pending = outbox.pending('tasks', 't1');
    expect(pending).toEqual({
      create: true,
      tombstone: false,
      fields: { name: 'second', order: 'a0' }
    });
    expect(outbox.pendingKeys()).toEqual(['tasks/t1']);
  });

  it('reports tombstone: true when the merged fields set purgedAt/deletedAt', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'DESTROY_DELETED_ITEMS',
      [
        change({
          collection: 'tasks',
          op: 'update',
          id: 't1',
          fields: { purgedAt: NOW.toISOString() }
        })
      ],
      NOW
    );
    expect(outbox.pending('tasks', 't1')?.tombstone).toBe(true);
  });

  it('returns undefined for a record with no pending changes', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    expect(outbox.pending('tasks', 'nope')).toBeUndefined();
  });
});

describe('Outbox.rewriteCreateAsUpdate', () => {
  it('rewrites a queued create into an update with the same fields, minus user (§11 lost-response retry)', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'CREATE_TASK',
      [
        change({
          collection: 'tasks',
          op: 'create',
          id: 't1',
          fields: { name: 'Buy milk', order: 'a0', user: USER }
        })
      ],
      NOW
    );

    const changed = await outbox.rewriteCreateAsUpdate('tasks', 't1');
    expect(changed).toBe(true);

    const [unit] = outbox.units();
    expect(unit.changes).toEqual([
      { collection: 'tasks', op: 'update', id: 't1', fields: { name: 'Buy milk', order: 'a0' } }
    ]);
  });

  it('is durable: reopening the outbox sees the rewritten change', async () => {
    const store = new MemoryStore();
    const { outbox: first } = await Outbox.open(store, USER);
    await first.enqueue(
      'CREATE_TASK',
      [change({ collection: 'tasks', op: 'create', id: 't1', fields: { name: 'x', user: USER } })],
      NOW
    );
    await first.rewriteCreateAsUpdate('tasks', 't1');

    const { outbox: reopened } = await Outbox.open(store, USER);
    expect(reopened.units()[0].changes[0].op).toBe('update');
  });

  it('is a no-op when nothing matches', async () => {
    const { outbox } = await Outbox.open(new MemoryStore(), USER);
    await outbox.enqueue(
      'CREATE_TAG',
      [change({ collection: 'tags', op: 'create', id: 't1' })],
      NOW
    );
    expect(await outbox.rewriteCreateAsUpdate('tasks', 'nope')).toBe(false);
  });
});

describe('QuarantineStore', () => {
  it('add/list/remove round trip', async () => {
    const store = new MemoryStore();
    const quarantine = new QuarantineStore(store, USER);
    const unit = {
      seq: 1,
      createdAt: NOW.toISOString(),
      actionType: 'X',
      changes: [],
      attempts: 1
    };
    const error = { kind: 'permanent' as const, status: 404, message: 'gone' };
    await quarantine.add(unit, error, NOW);

    const entries = await quarantine.list();
    expect(entries).toHaveLength(1);
    expect(entries[0].unit).toEqual(unit);

    await quarantine.remove(1);
    expect(await quarantine.list()).toHaveLength(0);
  });
});
