// AF1 (AREAS_AND_OKRS.md §3.6): the reducer rules for areas, and the single-record guarantee of a drag.

import { describe, expect, it } from 'vitest';
import { compareOrder } from '../models/order';
import type { Project, Tag, ThingsData } from '../models/types';
import { EMPTY_USER_SETTINGS } from '../models/preferences';
import { AREA_PERSONAL_ID, AREA_WORK_ID, sampleData, withAreas } from '../fixtures/sampleData';
import { createActions } from './actions';
import { diffThingsData } from './diff';
import { reducer, type Action } from './reducer';

function tag(id: string, name: string, overrides: Partial<Tag> = {}): Tag {
  return { id, name, isArea: false, areaOrder: null, ...overrides };
}

function project(id: string, order: string, overrides: Partial<Project> = {}): Project {
  return {
    id,
    kind: 'project',
    name: id,
    notes: '',
    order,
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    importance: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    tagIds: [],
    areaOrder: {},
    ...overrides
  };
}

function dataOf(overrides: Partial<ThingsData> = {}): ThingsData {
  return { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS, ...overrides };
}

const keyOf = (data: ThingsData, projectId: string, areaId: string) =>
  data.projects.find(p => p.id === projectId)!.areaOrder[areaId];

describe('withAreas fixture', () => {
  it('leaves the base fixtures untouched and gives two areas and a multi-area project', () => {
    expect(sampleData.tags.every(t => !t.isArea)).toBe(true);
    const data = withAreas(sampleData);
    expect(data.tags.filter(t => t.isArea).map(t => t.areaOrder)).toEqual(['a0', 'a1']);
    const multi = data.projects.find(p => p.tagIds.length === 2)!;
    expect(Object.keys(multi.areaOrder).sort()).toEqual([AREA_PERSONAL_ID, AREA_WORK_ID].sort());
    expect(data.tasks.filter(t => t.projectId === multi.id)).toHaveLength(2);
  });
});

describe('createArea / CREATE_AREA', () => {
  it('creates one tag record that is an area, keyed after the last area', () => {
    const before = dataOf({ tags: [tag('t1', 'Work', { isArea: true, areaOrder: 'a0' })] });
    const after = reducer(before, { type: 'CREATE_AREA', id: 't2', name: 'Home' });
    expect(after.tags[1]).toMatchObject({ id: 't2', isArea: true });
    expect(after.tags[1].areaOrder! > 'a0').toBe(true);
    expect(diffThingsData(before, after)).toHaveLength(1);
  });

  it('promotes an existing tag of the same trimmed, case-insensitive name instead', () => {
    const p = project('p1', 'a0', { tagIds: ['t1'] });
    const before = dataOf({ tags: [tag('t1', 'Work')], projects: [p] });
    const after = reducer(before, { type: 'CREATE_AREA', id: 'new', name: '  work ' });
    expect(after.tags).toHaveLength(1);
    expect(after.tags[0]).toMatchObject({ id: 't1', isArea: true });
    expect(keyOf(after, 'p1', 't1')).toBeDefined();
  });

  it('the action returns the existing id, or a fresh one', () => {
    let data = dataOf({ tags: [tag('tagexisting0000', 'Work')] });
    const actions = createActions(
      (action: Action) => {
        data = reducer(data, action);
      },
      () => data,
      () => 'inbox',
      () => {}
    );
    expect(actions.createArea('WORK')).toBe('tagexisting0000');
    const id = actions.createArea('Home');
    expect(id).toMatch(/^[a-z0-9]{15}$/);
    expect(data.tags.find(t => t.id === id)?.isArea).toBe(true);
  });
});

describe('setTagIsArea / SET_TAG_IS_AREA', () => {
  const base = () =>
    dataOf({
      tags: [tag('g1', 'Work', { isArea: true, areaOrder: 'a0' }), tag('g2', 'Home')],
      projects: [
        project('pb', 'a1', { tagIds: ['g2'] }),
        project('pa', 'a0', { tagIds: ['g2'] }),
        project('px', 'a2', { tagIds: [] })
      ]
    });

  it('promote: the tag gets a key after the areas; carrying projects get keys in `order` order', () => {
    const before = base();
    const after = reducer(before, { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: true });
    const g2 = after.tags.find(t => t.id === 'g2')!;
    expect(g2.isArea).toBe(true);
    expect(g2.areaOrder! > 'a0').toBe(true);
    expect(keyOf(after, 'pa', 'g2') < keyOf(after, 'pb', 'g2')).toBe(true);
    expect(after.projects.find(p => p.id === 'px')).toBe(before.projects.find(p => p.id === 'px'));
    // One update per carrying project plus the tag.
    expect(diffThingsData(before, after)).toHaveLength(3);
  });

  it('promote keeps entries that already exist and appends after the group', () => {
    const before = base();
    before.projects[0] = { ...before.projects[0], areaOrder: { g2: 'a5' } }; // pb
    const after = reducer(before, { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: true });
    expect(keyOf(after, 'pb', 'g2')).toBe('a5');
    expect(keyOf(after, 'pa', 'g2') > 'a5').toBe(true);
  });

  it('demote clears the tag but leaves project entries', () => {
    const data = withAreas(sampleData);
    const after = reducer(data, { type: 'SET_TAG_IS_AREA', id: AREA_WORK_ID, isArea: false });
    expect(after.tags.find(t => t.id === AREA_WORK_ID)).toMatchObject({
      isArea: false,
      areaOrder: null
    });
    expect(after.projects).toEqual(data.projects);
    expect(diffThingsData(data, after)).toHaveLength(1);
  });

  it('promote, demote, promote reuses the project keys', () => {
    const start = reducer(base(), { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: true });
    const keys = start.projects.map(p => p.areaOrder);
    const demoted = reducer(start, { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: false });
    const again = reducer(demoted, { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: true });
    expect(again.projects.map(p => p.areaOrder)).toEqual(keys);
    // Only the tag changes on the second promote.
    expect(diffThingsData(demoted, again)).toHaveLength(1);
  });

  it('promoting then demoting a tag leaves the data intact (AF5)', () => {
    const data = withAreas(sampleData);
    const plain = data.tags.find(t => !t.isArea)!;
    // Tag a project and a to-do with the plain tag first, so there is something to disturb.
    const tagged = reducer(
      reducer(data, { type: 'ADD_ITEM_TAG', id: data.projects[0].id, tagId: plain.id }),
      { type: 'ADD_ITEM_TAG', id: data.tasks[0].id, tagId: plain.id }
    );
    const promoted = reducer(tagged, { type: 'SET_TAG_IS_AREA', id: plain.id, isArea: true });
    const demoted = reducer(promoted, { type: 'SET_TAG_IS_AREA', id: plain.id, isArea: false });

    // Items keep their tags; the tag is back to a plain one with its name.
    expect(demoted.tasks).toEqual(tagged.tasks);
    expect(demoted.tags).toEqual(tagged.tags);
    // The promoted project's `areaOrder` entry stays (AF1: ignored while demoted, reused on re-promote).
    expect(demoted.projects.find(p => p.id === data.projects[0].id)!.areaOrder[plain.id]).toBe(
      promoted.projects.find(p => p.id === data.projects[0].id)!.areaOrder[plain.id]
    );
    expect(demoted.projects.map(p => p.tagIds)).toEqual(tagged.projects.map(p => p.tagIds));
    const again = reducer(demoted, { type: 'SET_TAG_IS_AREA', id: plain.id, isArea: true });
    expect(again.projects).toEqual(promoted.projects);
  });

  it('is a no-op when nothing changes', () => {
    const data = base();
    expect(reducer(data, { type: 'SET_TAG_IS_AREA', id: 'g1', isArea: true })).toBe(data);
    expect(
      diffThingsData(data, reducer(data, { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: false }))
    ).toEqual([]);
  });
});

describe('reorderAreas / REORDER_AREAS', () => {
  it('one drag changes exactly one tag', () => {
    const data = dataOf({
      tags: ['a', 'b', 'c', 'd'].map((id, i) => tag(id, id, { isArea: true, areaOrder: `a${i}` }))
    });
    const after = reducer(data, { type: 'REORDER_AREAS', ids: ['d', 'a', 'b', 'c'] });
    const changes = diffThingsData(data, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ collection: 'tags', id: 'd' });
    const order = [...after.tags]
      .map(t => ({ id: t.id, order: t.areaOrder! }))
      .sort(compareOrder)
      .map(t => t.id);
    expect(order).toEqual(['d', 'a', 'b', 'c']);
  });
});

describe('reorderAreaProjects / REORDER_AREA_PROJECTS', () => {
  const setup = () =>
    reducer(
      dataOf({
        tags: [tag('g1', 'Work'), tag('g2', 'Home')],
        projects: [
          project('p1', 'a0', { tagIds: ['g1'] }),
          project('p2', 'a1', { tagIds: ['g1', 'g2'] }),
          project('p3', 'a2', { tagIds: ['g1'] }),
          project('p4', 'a3', { tagIds: ['g2'] })
        ]
      }),
      { type: 'SET_TAG_IS_AREA', id: 'g1', isArea: true }
    );

  it('one drag in one group changes one record and one key; the other group is untouched', () => {
    let data = setup();
    data = reducer(data, { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: true });
    const after = reducer(data, {
      type: 'REORDER_AREA_PROJECTS',
      areaId: 'g1',
      ids: ['p3', 'p1', 'p2']
    });
    const changes = diffThingsData(data, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ collection: 'projects', id: 'p3' });
    expect(Object.keys(changes[0].fields!)).toEqual(['areaOrder']);
    // p2 is in both groups: its map is untouched, so g2 is unchanged.
    expect(after.projects.find(p => p.id === 'p2')!.areaOrder).toEqual(
      data.projects.find(p => p.id === 'p2')!.areaOrder
    );
    expect(after.projects.find(p => p.id === 'p3')!.areaOrder.g2).toBeUndefined();
    const order = after.projects
      .filter(p => p.areaOrder.g1 !== undefined)
      .map(p => ({ id: p.id, order: p.areaOrder.g1 }))
      .sort(compareOrder)
      .map(p => p.id);
    expect(order).toEqual(['p3', 'p1', 'p2']);
  });

  it('moving a multi-area project in one group leaves its other key as it was', () => {
    const base = reducer(setup(), { type: 'SET_TAG_IS_AREA', id: 'g2', isArea: true });
    const g2Key = keyOf(base, 'p2', 'g2');
    const after = reducer(base, {
      type: 'REORDER_AREA_PROJECTS',
      areaId: 'g1',
      ids: ['p2', 'p1', 'p3']
    });
    expect(keyOf(after, 'p2', 'g2')).toBe(g2Key);
    expect(diffThingsData(base, after)).toHaveLength(1);
  });

  it('an unchanged order changes nothing', () => {
    const data = setup();
    const ids = data.projects
      .filter(p => p.areaOrder.g1 !== undefined)
      .sort((a, b) =>
        compareOrder({ id: a.id, order: a.areaOrder.g1 }, { id: b.id, order: b.areaOrder.g1 })
      )
      .map(p => p.id);
    expect(reducer(data, { type: 'REORDER_AREA_PROJECTS', areaId: 'g1', ids })).toBe(data);
  });

  describe('keyless members (a tag merge, or a tag added on another device)', () => {
    const keyless = () =>
      dataOf({
        tags: [tag('g1', 'Work', { isArea: true, areaOrder: 'a0' })],
        projects: [
          project('p1', 'a0', { tagIds: ['g1'], areaOrder: { g1: 'a0' } }),
          project('p2', 'a1', { tagIds: ['g1'], areaOrder: { g1: 'a1' } }),
          project('p3', 'a2', { tagIds: ['g1'] }),
          project('p4', 'a3', { tagIds: ['g1'] })
        ]
      });

    it('dragging a keyless project gives it a key and moves it in the same update', () => {
      const before = keyless();
      const after = reducer(before, {
        type: 'REORDER_AREA_PROJECTS',
        areaId: 'g1',
        ids: ['p3', 'p1', 'p2', 'p4']
      });
      const order = after.projects
        .filter(p => p.areaOrder.g1 !== undefined)
        .map(p => ({ id: p.id, order: p.areaOrder.g1 }))
        .sort(compareOrder)
        .map(p => p.id);
      expect(order).toEqual(['p3', 'p1', 'p2', 'p4']);
      // p3 moved (one key) and p4 healed after the last key: two records, never p1 or p2.
      expect(
        diffThingsData(before, after)
          .map(change => change.id)
          .sort()
      ).toEqual(['p3', 'p4']);
    });

    it('dragging a keyed project among keyless ones heals the keyless ones after the last key', () => {
      const before = keyless();
      const after = reducer(before, {
        type: 'REORDER_AREA_PROJECTS',
        areaId: 'g1',
        ids: ['p2', 'p1', 'p3', 'p4']
      });
      expect(keyOf(after, 'p3', 'g1')! > keyOf(after, 'p2', 'g1')!).toBe(true);
      expect(keyOf(after, 'p4', 'g1')! > keyOf(after, 'p3', 'g1')!).toBe(true);
      expect(keyOf(after, 'p1', 'g1')! > keyOf(after, 'p2', 'g1')!).toBe(true);
      expect(keyOf(after, 'p1', 'g1')! < keyOf(after, 'p3', 'g1')!).toBe(true);
    });

    it('a drop that changes no order still heals missing keys, and only those', () => {
      const before = keyless();
      const after = reducer(before, {
        type: 'REORDER_AREA_PROJECTS',
        areaId: 'g1',
        ids: ['p1', 'p2', 'p3', 'p4']
      });
      expect(
        diffThingsData(before, after)
          .map(change => change.id)
          .sort()
      ).toEqual(['p3', 'p4']);
    });
  });
});

describe('a project gaining an area tag gets a key in the same update', () => {
  const base = () =>
    dataOf({
      tags: [tag('g1', 'Work', { isArea: true, areaOrder: 'a0' }), tag('plain', 'Errands')],
      projects: [
        project('p1', 'a0', { tagIds: ['g1'], areaOrder: { g1: 'a0' } }),
        project('p2', 'a1')
      ],
      tasks: []
    });

  const check = (action: Action) => {
    const before = base();
    const after = reducer(before, action);
    expect(keyOf(after, 'p2', 'g1')! > 'a0').toBe(true);
    const changes = diffThingsData(before, after);
    expect(changes).toHaveLength(1);
    expect(Object.keys(changes[0].fields!).sort()).toEqual(['areaOrder', 'tagIds']);
  };

  it('ADD_ITEM_TAG', () => check({ type: 'ADD_ITEM_TAG', id: 'p2', tagId: 'g1' }));
  it('SET_ITEM_TAGS', () => check({ type: 'SET_ITEM_TAGS', id: 'p2', tagIds: ['g1', 'plain'] }));
  it('UPDATE_PROJECT with tagIds', () =>
    check({ type: 'UPDATE_PROJECT', id: 'p2', patch: { tagIds: ['g1'] } }));

  it('a non-area tag adds no key, removing a tag keeps the entry, re-adding reuses it', () => {
    const before = base();
    const plain = reducer(before, { type: 'ADD_ITEM_TAG', id: 'p2', tagId: 'plain' });
    expect(plain.projects[1].areaOrder).toEqual({});
    const removed = reducer(before, { type: 'REMOVE_ITEM_TAG', id: 'p1', tagId: 'g1' });
    expect(removed.projects[0].areaOrder).toEqual({ g1: 'a0' });
    const readded = reducer(removed, { type: 'ADD_ITEM_TAG', id: 'p1', tagId: 'g1' });
    expect(readded.projects[0].areaOrder).toEqual({ g1: 'a0' });
  });

  it('a task gaining an area tag has no areaOrder', () => {
    const data = {
      ...base(),
      tasks: [
        {
          kind: 'task' as const,
          id: 't1',
          name: '',
          notes: '',
          order: 'a0',
          status: 'new' as const,
          when: 'anytime' as const,
          isDeleted: false,
          deadline: null,
          upcomingAt: null,
          processedAt: null,
          deletedAt: null,
          importance: null,
          createdAt: new Date(),
          tagIds: [],
          subtasks: [],
          isInbox: false,
          projectId: null
        }
      ]
    };
    const after = reducer(data, { type: 'ADD_ITEM_TAG', id: 't1', tagId: 'g1' });
    expect(after.tasks[0]).not.toHaveProperty('areaOrder');
    expect(after.projects).toBe(data.projects);
  });
});

describe('capture while focused (AF6, AO7, AE4)', () => {
  const setup = (
    data: ThingsData,
    view: Parameters<typeof createActions>[2] extends () => infer V ? V : never
  ) => {
    const dispatched: Action[] = [];
    let current = data;
    const actions = createActions(
      (action: Action) => {
        dispatched.push(action);
        current = reducer(current, action);
      },
      () => current,
      () => view,
      () => {}
    );
    return {
      actions,
      dispatched,
      get data() {
        return current;
      }
    };
  };
  const areaData = () =>
    dataOf({
      tags: [
        tag('g1', 'Work', { isArea: true, areaOrder: 'a0' }),
        tag('g2', 'Home', { isArea: true, areaOrder: 'a1' })
      ],
      projects: [
        project('pw', 'a0', { tagIds: ['g1'], areaOrder: { g1: 'a0' } }),
        project('pn', 'a1')
      ]
    });

  it('a to-do created while focused carries the area, in the one create action', () => {
    const before = areaData();
    const s = setup(before, 'inbox');
    const id = s.actions.createTask('g1');
    expect(s.dispatched).toHaveLength(1);
    expect(s.data.tasks.find(t => t.id === id)?.tagIds).toEqual(['g1']);
    expect(diffThingsData(before, s.data)).toHaveLength(1);
  });

  it('a to-do created inside a project that has the area gets nothing extra', () => {
    const s = setup(areaData(), { project: 'pw' });
    const id = s.actions.createTask('g1');
    expect(s.data.tasks.find(t => t.id === id)?.tagIds).toEqual([]);
  });

  it('a to-do created inside a project without the area gets it', () => {
    const s = setup(areaData(), { project: 'pn' });
    const id = s.actions.createTask('g1');
    expect(s.data.tasks.find(t => t.id === id)?.tagIds).toEqual(['g1']);
  });

  it('a project created while focused carries the area and its key, as one record', () => {
    const before = areaData();
    const s = setup(before, 'inbox');
    const id = s.actions.createProject('g1');
    const created = s.data.projects.find(p => p.id === id)!;
    expect(created.tagIds).toEqual(['g1']);
    expect(created.areaOrder.g1 > 'a0').toBe(true);
    expect(diffThingsData(before, s.data)).toHaveLength(1);
  });

  it('adds nothing with no area (Focus on All or the flag off), or for a tag that is not an area', () => {
    const s = setup(areaData(), 'inbox');
    const t1 = s.actions.createTask();
    const t2 = s.actions.createTask(null);
    const p1 = s.actions.createProject();
    const t3 = s.actions.createTask('missing');
    expect(s.data.tasks.find(t => t.id === t1)?.tagIds).toEqual([]);
    expect(s.data.tasks.find(t => t.id === t2)?.tagIds).toEqual([]);
    expect(s.data.tasks.find(t => t.id === t3)?.tagIds).toEqual([]);
    expect(s.data.projects.find(p => p.id === p1)?.tagIds).toEqual([]);
    expect(s.data.projects.find(p => p.id === p1)?.areaOrder).toEqual({});
  });
});
