import { describe, expect, it } from 'vitest';
import {
  classifyError,
  coalesce,
  isolate,
  planBatch,
  rewriteAlreadyExistsAsUpdate,
  rewriteCreateAsUpdate,
  sendBatch
} from './batch';
import type { SubRequest } from './batch';
import type { OutboxUnit, SyncError, WireChange } from './types';

const NOW = '2026-02-01T12:00:00.000Z';

function unit(seq: number, changes: WireChange[]): OutboxUnit {
  return { seq, createdAt: NOW, actionType: 'TEST', changes, attempts: 0 };
}

function wc(
  overrides: Partial<WireChange> & Pick<WireChange, 'collection' | 'op' | 'id'>
): WireChange {
  return { fields: {}, ...overrides } as WireChange;
}

describe('user_settings in a batch', () => {
  it('coalesces preference updates per record, and sends them with the other updates, before tombstones', () => {
    const units = [
      unit(1, [
        wc({
          collection: 'user_settings',
          op: 'update',
          id: 'u1',
          fields: { weekStartsOn: 'sunday' }
        })
      ]),
      unit(2, [
        wc({ collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } }),
        wc({
          collection: 'user_settings',
          op: 'update',
          id: 'u1',
          fields: { urgencyWindow: '3days' }
        })
      ])
    ];
    expect(coalesce(units)).toEqual([
      {
        collection: 'user_settings',
        op: 'update',
        id: 'u1',
        fields: { weekStartsOn: 'sunday', urgencyWindow: '3days' }
      },
      { collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } }
    ]);
  });

  it('an update never needs a create budget', () => {
    const plan = planBatch(
      [
        unit(1, [
          wc({ collection: 'user_settings', op: 'update', id: 'u1', fields: { weekStartsOn: '' } })
        ])
      ],
      { maxRequests: 200, createsRemaining: { tasks: 0, projects: 0, tags: 0 } }
    );
    expect(plan?.requests).toHaveLength(1);
  });
});

describe('coalesce', () => {
  it('create then updates merge into one create, later field wins', () => {
    const units = [
      unit(1, [
        wc({ collection: 'tasks', op: 'create', id: 't1', fields: { name: 'a', order: 'a0' } })
      ]),
      unit(2, [wc({ collection: 'tasks', op: 'update', id: 't1', fields: { name: 'b' } })])
    ];
    const result = coalesce(units);
    expect(result).toEqual([
      { collection: 'tasks', op: 'create', id: 't1', fields: { name: 'b', order: 'a0' } }
    ]);
  });

  it('updates merge, later wins', () => {
    const units = [
      unit(1, [
        wc({ collection: 'tasks', op: 'update', id: 't1', fields: { name: 'a', order: 'a0' } })
      ]),
      unit(2, [wc({ collection: 'tasks', op: 'update', id: 't1', fields: { name: 'b' } })])
    ];
    const result = coalesce(units);
    expect(result).toEqual([
      { collection: 'tasks', op: 'update', id: 't1', fields: { name: 'b', order: 'a0' } }
    ]);
  });

  it('create then a tombstone in the same input drops both', () => {
    const units = [
      unit(1, [
        wc({ collection: 'tasks', op: 'create', id: 't1', fields: { name: 'a' } }),
        wc({ collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } })
      ])
    ];
    expect(coalesce(units)).toEqual([]);
  });

  it('orders creates: tags, then projects, then tasks', () => {
    const units = [
      unit(1, [
        wc({ collection: 'tasks', op: 'create', id: 't1', fields: {} }),
        wc({ collection: 'projects', op: 'create', id: 'p1', fields: {} }),
        wc({ collection: 'tags', op: 'create', id: 'g1', fields: {} })
      ])
    ];
    const result = coalesce(units);
    expect(result.map(r => r.collection)).toEqual(['tags', 'projects', 'tasks']);
  });

  it('tombstones sort last, after non-tombstone updates', () => {
    const units = [
      unit(1, [
        wc({ collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } }),
        wc({ collection: 'tasks', op: 'update', id: 't2', fields: { name: 'x' } })
      ])
    ];
    const result = coalesce(units);
    expect(result.map(r => r.id)).toEqual(['t2', 't1']);
  });

  it('tombstone order within tombstones: tasks, projects, tags', () => {
    const units = [
      unit(1, [
        wc({ collection: 'tags', op: 'update', id: 'g1', fields: { deletedAt: NOW } }),
        wc({ collection: 'projects', op: 'update', id: 'p1', fields: { purgedAt: NOW } }),
        wc({ collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } })
      ])
    ];
    const result = coalesce(units);
    expect(result.map(r => r.collection)).toEqual(['tasks', 'projects', 'tags']);
  });

  it('a record whose merged update both edits fields and sets a tombstone is grouped with tombstones', () => {
    const units = [
      unit(1, [wc({ collection: 'tasks', op: 'update', id: 't1', fields: { name: 'x' } })]),
      unit(2, [wc({ collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } })])
    ];
    const result = coalesce(units);
    expect(result).toEqual([
      { collection: 'tasks', op: 'update', id: 't1', fields: { name: 'x', purgedAt: NOW } }
    ]);
  });

  it('a drag coalesces to exactly one update keeping the last order', () => {
    const units = [
      unit(1, [wc({ collection: 'tasks', op: 'update', id: 't1', fields: { order: 'a0' } })]),
      unit(2, [wc({ collection: 'tasks', op: 'update', id: 't1', fields: { order: 'a1' } })])
    ];
    const result = coalesce(units);
    expect(result).toEqual([
      { collection: 'tasks', op: 'update', id: 't1', fields: { order: 'a1' } }
    ]);
  });
});

describe('planBatch: limits', () => {
  it('takes only whole units that fit under maxRequests, splitting across batches', () => {
    const units = [
      unit(1, [wc({ collection: 'tasks', op: 'update', id: 't1', fields: { name: 'a' } })]),
      unit(2, [wc({ collection: 'tasks', op: 'update', id: 't2', fields: { name: 'b' } })]),
      unit(3, [wc({ collection: 'tasks', op: 'update', id: 't3', fields: { name: 'c' } })])
    ];
    const plan = planBatch(units, {
      maxRequests: 2,
      createsRemaining: { tasks: 100, projects: 100, tags: 100 }
    });
    expect(plan).not.toBeNull();
    expect(plan!.requests).toHaveLength(2);
    expect(plan!.covers.map(c => c.seq)).toEqual([1, 2]);
  });

  it('an oversized single unit splits by whole record', () => {
    const changes: WireChange[] = [];
    for (let i = 0; i < 5; i++) {
      changes.push(
        wc({ collection: 'tasks', op: 'update', id: `t${i}`, fields: { purgedAt: NOW } })
      );
    }
    const units = [unit(1, changes)];
    const plan = planBatch(units, {
      maxRequests: 2,
      createsRemaining: { tasks: 100, projects: 100, tags: 100 }
    });
    expect(plan).not.toBeNull();
    expect(plan!.requests.length).toBeLessThanOrEqual(2);
    // the cover for seq 1 only lists the ids actually included
    const cover = plan!.covers.find(c => c.seq === 1);
    expect(cover?.ids?.length).toBe(plan!.requests.length);
  });

  it('the per-collection create budget holds creates back', () => {
    const units = [unit(1, [wc({ collection: 'tasks', op: 'create', id: 't1', fields: {} })])];
    const plan = planBatch(units, {
      maxRequests: 200,
      createsRemaining: { tasks: 0, projects: 100, tags: 100 }
    });
    expect(plan).toBeNull();
  });

  it('returns null for an empty outbox', () => {
    expect(
      planBatch([], { maxRequests: 200, createsRemaining: { tasks: 1, projects: 1, tags: 1 } })
    ).toBeNull();
  });

  it('a unit whose changes fully cancel out (create+tombstone) is covered with zero requests', () => {
    const units = [
      unit(1, [
        wc({ collection: 'tasks', op: 'create', id: 't1', fields: {} }),
        wc({ collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } })
      ])
    ];
    const plan = planBatch(units, {
      maxRequests: 1,
      createsRemaining: { tasks: 0, projects: 0, tags: 0 }
    });
    expect(plan).toEqual({ requests: [], covers: [{ seq: 1 }] });
  });

  it('splitting an oversized unit of task creates referencing a project keeps the project create first', () => {
    // A single unit with one project create plus 250 task creates that all reference it (e.g. "create
    // project, then move 250 inbox tasks into it" queued while offline). The split must put the
    // project's create ahead of every task create that references it — putting task creates first (the
    // old "tasks before projects before tags" split order, meant only for tombstones) would have the
    // server reject every task create with a dangling `project` reference.
    const changes: WireChange[] = [
      wc({ collection: 'projects', op: 'create', id: 'proj1', fields: {} }),
      ...Array.from({ length: 250 }, (_, i) =>
        wc({ collection: 'tasks', op: 'create', id: `t${i}`, fields: { project: 'proj1' } })
      )
    ];
    const units = [unit(1, changes)];
    const plan = planBatch(units, {
      maxRequests: 200,
      createsRemaining: { tasks: 400, projects: 400, tags: 400 }
    });
    expect(plan).not.toBeNull();
    expect(plan!.requests[0]).toMatchObject({ collection: 'projects', id: 'proj1', op: 'create' });
    expect(plan!.requests.length).toBeLessThanOrEqual(200);
    // Every task create present in this chunk comes after the project create it references.
    const projectIndex = plan!.requests.findIndex(r => r.collection === 'projects');
    for (const [i, r] of plan!.requests.entries()) {
      if (r.collection === 'tasks') {
        expect(i).toBeGreaterThan(projectIndex);
      }
    }
  });

  it('returns null (not just the tasks) when the project create budget is exhausted but the task budget is not', () => {
    const changes: WireChange[] = [
      wc({ collection: 'projects', op: 'create', id: 'proj1', fields: {} }),
      wc({ collection: 'tasks', op: 'create', id: 't1', fields: { project: 'proj1' } })
    ];
    const units = [unit(1, changes)];
    const plan = planBatch(units, {
      maxRequests: 200,
      createsRemaining: { tasks: 400, projects: 0, tags: 400 }
    });
    expect(plan).toBeNull();
  });

  it('an oversized Empty Trash (tombstone updates) still splits tasks before projects before tags', () => {
    const changes: WireChange[] = [
      wc({ collection: 'tags', op: 'update', id: 'g1', fields: { deletedAt: NOW } }),
      wc({ collection: 'projects', op: 'update', id: 'p1', fields: { purgedAt: NOW } }),
      wc({ collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: NOW } }),
      wc({ collection: 'tasks', op: 'update', id: 't2', fields: { purgedAt: NOW } })
    ];
    const units = [unit(1, changes)];
    const plan = planBatch(units, {
      maxRequests: 2,
      createsRemaining: { tasks: 0, projects: 0, tags: 0 }
    });
    expect(plan).not.toBeNull();
    expect(plan!.requests.map(r => r.collection)).toEqual(['tasks', 'tasks']);
  });
});

describe('sendBatch', () => {
  it('calls collection().create()/.update() and returns each response body', async () => {
    const calls: unknown[] = [];
    const fakePb = {
      createBatch: () => ({
        collection: (name: string) => ({
          create: (body: unknown) => calls.push(['create', name, body]),
          update: (id: string, body: unknown) => calls.push(['update', name, id, body])
        }),
        send: async () => [{ status: 200, body: { id: 't1' } }]
      })
    };
    const results = await sendBatch(fakePb as never, [
      { collection: 'tasks', op: 'create', id: 't1', fields: { name: 'x' } }
    ]);
    expect(calls).toEqual([['create', 'tasks', { id: 't1', name: 'x' }]]);
    expect(results).toEqual([{ id: 't1' }]);
  });
});

describe('classifyError', () => {
  it('network: no status / abort', () => {
    expect(classifyError({ status: 0, message: 'fetch failed' }).kind).toBe('network');
    expect(classifyError({ isAbort: true, message: 'aborted' }).kind).toBe('network');
  });

  it('server: 5xx', () => {
    expect(classifyError({ status: 502, message: 'bad gateway' }).kind).toBe('server');
  });

  it('outer 401 -> auth, outer 403 -> forbidden', () => {
    expect(classifyError({ status: 401, message: 'x' }).kind).toBe('auth');
    expect(classifyError({ status: 403, message: 'x' }).kind).toBe('forbidden');
  });

  it('outer 429 -> rateLimited', () => {
    expect(classifyError({ status: 429, message: 'Too Many Requests.' }).kind).toBe('rateLimited');
  });

  it('outer 400 without data.requests -> config', () => {
    const err = { status: 400, message: 'Invalid batch request data.', response: { data: {} } };
    expect(classifyError(err).kind).toBe('config');
  });

  // The following bodies mirror backend/sync_behavior_test.go and backend/api_rules_test.go.

  it('outer 400 with nested 429 -> rateLimited (TestSyncBehaviorBatchCreatesCountTowardCreateRateLimit)', () => {
    const err = {
      status: 400,
      message: 'Batch transaction failed.',
      response: {
        data: {
          requests: {
            '60': {
              code: 'batch_request_failed',
              response: { status: 429, message: 'Too Many Requests.' }
            }
          }
        }
      }
    };
    const classified = classifyError(err);
    expect(classified.kind).toBe('rateLimited');
    expect(classified.subRequestIndex).toBe(60);
  });

  it('nested 400 validation_not_unique on tags create -> tagConflict (TestSyncBehaviorBatchUniqueTagViolationFailsWholeBatch)', () => {
    const err = {
      status: 400,
      message: 'Batch transaction failed.',
      response: {
        data: {
          requests: {
            '1': {
              code: 'batch_request_failed',
              response: {
                status: 400,
                message: 'Failed to create record.',
                data: { name: { code: 'validation_not_unique', message: 'Value must be unique.' } }
              }
            }
          }
        }
      }
    };
    const classified = classifyError(err);
    expect(classified.kind).toBe('tagConflict');
    expect(classified.subRequestIndex).toBe(1);
    expect(classified.field).toBe('name');
  });

  it('nested 400 validation_not_unique on `id` -> alreadyExists, the lost-response retry shape (TestSyncBehaviorBatchRecreateExistingIdSameUserIsValidationNotUnique)', () => {
    // Fixture copied from backend/sync_behavior_test.go's
    // TestSyncBehaviorBatchRecreateExistingId* — both the same-user and
    // another-user cases produce this identical shape, so there is nothing
    // to branch on beyond the field name.
    const err = {
      status: 400,
      message: 'Batch transaction failed.',
      response: {
        data: {
          requests: {
            '1': {
              code: 'batch_request_failed',
              response: {
                status: 400,
                message: 'Failed to create record.',
                data: { id: { code: 'validation_not_unique', message: 'Value must be unique.' } }
              }
            }
          }
        }
      }
    };
    const classified = classifyError(err);
    expect(classified.kind).toBe('alreadyExists');
    expect(classified.field).toBe('id');
    expect(classified.subRequestIndex).toBe(1);
  });

  it('nested 400 validation_not_unique on a field other than name/id -> permanent', () => {
    // `tags.name` (tagConflict) and `id` (alreadyExists) are the only two fields with special handling;
    // any other field's `validation_not_unique` is a real, permanent problem.
    const err = {
      status: 400,
      message: 'Batch transaction failed.',
      response: {
        data: {
          requests: {
            '0': {
              code: 'batch_request_failed',
              response: {
                status: 400,
                message: 'Failed to create record.',
                data: { notes: { code: 'validation_not_unique', message: 'Value must be unique.' } }
              }
            }
          }
        }
      }
    };
    const classified = classifyError(err);
    expect(classified.kind).toBe('permanent');
    expect(classified.field).toBe('notes');
    expect(classified.subRequestIndex).toBe(0);
  });

  it('nested 404 -> permanent (TestSyncBehaviorBatchNonexistentIdDeleteRollsBackWhole)', () => {
    const err = {
      status: 400,
      message: 'Batch transaction failed.',
      response: {
        data: {
          requests: {
            '1': {
              code: 'batch_request_failed',
              response: { status: 404, message: "wasn't found" }
            }
          }
        }
      }
    };
    const classified = classifyError(err);
    expect(classified.kind).toBe('permanent');
    expect(classified.subRequestIndex).toBe(1);
  });

  it('nested other 400 (relation ownership) -> permanent (TestAPIRulesBatchOneInvalidSubRequestFailsWhole)', () => {
    const err = {
      status: 400,
      message: 'Batch transaction failed.',
      response: {
        data: {
          requests: {
            '1': {
              code: 'batch_request_failed',
              response: { status: 400, message: 'Failed to create record.', data: {} }
            }
          }
        }
      }
    };
    expect(classifyError(err).kind).toBe('permanent');
  });

  it('D15: update referencing a purged project -> nested 404 -> permanent (TestTombstonesTaskReferencingPurgedProjectRefused)', () => {
    const err = {
      status: 400,
      response: {
        data: {
          requests: {
            '0': { code: 'batch_request_failed', response: { status: 404, message: 'x' } }
          }
        }
      }
    };
    expect(classifyError(err).kind).toBe('permanent');
  });
});

describe('isolate', () => {
  it('finds the one failing unit among several', async () => {
    const units = [unit(1, []), unit(2, []), unit(3, [])];
    const error = { kind: 'permanent' as const, status: 404, message: 'gone' };
    const result = await isolate(units, async ([u]) => (u.seq === 2 ? error : 'ok'));
    expect(result).toEqual({ failing: units[1], error });
  });

  it('resolves null when every unit resends fine', async () => {
    const units = [unit(1, []), unit(2, [])];
    const result = await isolate(units, async () => 'ok');
    expect(result).toBeNull();
  });
});

describe('rewriteCreateAsUpdate', () => {
  it('turns a create into an update with the same fields, minus `user`', () => {
    const request: SubRequest = {
      collection: 'tasks',
      op: 'create',
      id: 'tska0000000001',
      fields: { name: 'A task', order: 'a0', status: 'new', when: 'anytime', user: 'usera00000001' }
    };
    expect(rewriteCreateAsUpdate(request)).toEqual({
      collection: 'tasks',
      op: 'update',
      id: 'tska0000000001',
      fields: { name: 'A task', order: 'a0', status: 'new', when: 'anytime' }
    });
  });

  it('leaves an update unchanged', () => {
    const request: SubRequest = {
      collection: 'tasks',
      op: 'update',
      id: 'tska0000000001',
      fields: { name: 'renamed' }
    };
    expect(rewriteCreateAsUpdate(request)).toEqual(request);
  });
});

describe('rewriteAlreadyExistsAsUpdate', () => {
  const requests: SubRequest[] = [
    {
      collection: 'tasks',
      op: 'create',
      id: 'okid000000001',
      fields: { name: 'fine', user: 'u1' }
    },
    {
      collection: 'tasks',
      op: 'create',
      id: 'dupid00000001',
      fields: { name: 'retried create', user: 'u1' }
    }
  ];

  it('rewrites only the sub-request the error points at (TestSyncBehaviorBatchRecreateExistingId*)', () => {
    const error: SyncError = {
      kind: 'alreadyExists',
      status: 400,
      message: 'Failed to create record.',
      subRequestIndex: 1,
      field: 'id'
    };
    const rewritten = rewriteAlreadyExistsAsUpdate(requests, error);
    expect(rewritten[0]).toEqual(requests[0]);
    expect(rewritten[1]).toEqual({
      collection: 'tasks',
      op: 'update',
      id: 'dupid00000001',
      fields: { name: 'retried create' }
    });
  });

  it('is a no-op for any other error kind', () => {
    const error: SyncError = {
      kind: 'permanent',
      status: 404,
      message: 'gone',
      subRequestIndex: 1
    };
    expect(rewriteAlreadyExistsAsUpdate(requests, error)).toEqual(requests);
  });

  it('is a no-op when the error has no subRequestIndex', () => {
    const error: SyncError = { kind: 'alreadyExists', status: 400, message: 'x' };
    expect(rewriteAlreadyExistsAsUpdate(requests, error)).toEqual(requests);
  });
});

// AF7 (AREAS_AND_OKRS §3.6): a project's `areaOrder` is one json field, so coalescing merges it like any
// other field: the whole map of the later write wins (the accepted limitation).
describe('coalesce: project areaOrder (AF7)', () => {
  it('a later areaOrder map replaces the earlier one as a whole', () => {
    const result = coalesce([
      unit(1, [
        wc({ collection: 'projects', op: 'update', id: 'p1', fields: { areaOrder: { g1: 'a0' } } })
      ]),
      unit(2, [
        wc({
          collection: 'projects',
          op: 'update',
          id: 'p1',
          fields: { areaOrder: { g1: 'a1', g2: 'a0' } }
        })
      ])
    ]);
    expect(result).toEqual([
      {
        collection: 'projects',
        op: 'update',
        id: 'p1',
        fields: { areaOrder: { g1: 'a1', g2: 'a0' } }
      }
    ]);
  });
});
