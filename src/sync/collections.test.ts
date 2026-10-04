import { describe, expect, it } from 'vitest';
import {
  COLLECTIONS,
  CREATE_ORDER,
  emptyCounts,
  isTombstone,
  isTombstoneFields,
  perCollection,
  SYNCED_COLLECTIONS,
  TOMBSTONE_ORDER,
  tombstoneFieldOf
} from './collections';
import type { ServerRecord } from './types';

const rec = (fields: Record<string, unknown>) => fields as unknown as ServerRecord<never>;

describe('collection registry', () => {
  it('lists every collection once, each with its own name', () => {
    expect([...SYNCED_COLLECTIONS].sort()).toEqual(['projects', 'tags', 'tasks', 'user_settings']);
    for (const name of SYNCED_COLLECTIONS) {
      expect(COLLECTIONS[name].name).toBe(name);
    }
  });

  it('user_settings is the singleton: never created by a client, never deleted', () => {
    expect(COLLECTIONS.user_settings.shape).toBe('singleton');
    expect(COLLECTIONS.user_settings.createRank).toBeNull();
    expect(COLLECTIONS.user_settings.tombstoneField).toBeNull();
    expect(COLLECTIONS.tasks.shape).toBe('records');
  });

  it('creates go tags, projects, tasks; tombstones go tasks, projects, tags', () => {
    expect(CREATE_ORDER).toEqual(['tags', 'projects', 'tasks']);
    expect(TOMBSTONE_ORDER).toEqual(['tasks', 'projects', 'tags']);
  });

  it("knows each collection's tombstone field", () => {
    expect(tombstoneFieldOf('tasks')).toBe('purgedAt');
    expect(tombstoneFieldOf('projects')).toBe('purgedAt');
    expect(tombstoneFieldOf('tags')).toBe('deletedAt');
    expect(tombstoneFieldOf('user_settings')).toBeNull();
  });

  it('builds a count per collection', () => {
    expect(emptyCounts()).toEqual({ tasks: 0, projects: 0, tags: 0, user_settings: 0 });
    expect(perCollection(c => c.length).tags).toBe(4);
  });
});

describe('isTombstone', () => {
  it('tasks/projects: purgedAt set means tombstone', () => {
    expect(isTombstone('tasks', rec({ purgedAt: '' }))).toBe(false);
    expect(isTombstone('tasks', rec({ purgedAt: '2026-01-01 00:00:00.000Z' }))).toBe(true);
    expect(isTombstone('projects', rec({ purgedAt: '2026-01-01 00:00:00.000Z' }))).toBe(true);
  });

  it('tags: deletedAt set means tombstone', () => {
    expect(isTombstone('tags', rec({ deletedAt: '' }))).toBe(false);
    expect(isTombstone('tags', rec({ deletedAt: '2026-01-01 00:00:00.000Z' }))).toBe(true);
  });

  it('user_settings is never a tombstone', () => {
    expect(isTombstone('user_settings', rec({ id: 'u1' }))).toBe(false);
  });
});

describe('isTombstoneFields', () => {
  it("detects a wire update that sets the collection's tombstone field", () => {
    expect(isTombstoneFields('tasks', { purgedAt: '2026-01-01T00:00:00.000Z' })).toBe(true);
    expect(isTombstoneFields('tasks', { purgedAt: '' })).toBe(false);
    expect(isTombstoneFields('tags', { deletedAt: '2026-01-01T00:00:00.000Z' })).toBe(true);
    expect(isTombstoneFields('tags', { purgedAt: '2026-01-01T00:00:00.000Z' })).toBe(false);
    expect(isTombstoneFields('user_settings', { weekStartsOn: 'monday' })).toBe(false);
  });
});
