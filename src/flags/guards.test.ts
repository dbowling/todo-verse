import { describe, expect, it } from 'vitest';
import {
  filterGuardedBindings,
  filterVisibleMenuItems,
  isMenuItemVisible,
  pickViewComponent,
  type ViewRegistryEntry
} from './guards';
import type { FlagResult } from './evaluate';
import type { FlagKey } from './registry';

const FLAGS_OFF: Record<FlagKey, FlagResult> = {
  'view.kanban': { value: false, source: 'code' },
  'view.eisenhower': { value: false, source: 'code' },
  'item.commitments': { value: false, source: 'code' },
  'area.focus': { value: false, source: 'code' }
};

const FLAGS_ON: Record<FlagKey, FlagResult> = {
  'view.kanban': { value: true, source: 'dev' },
  'view.eisenhower': { value: false, source: 'code' },
  'item.commitments': { value: false, source: 'code' },
  'area.focus': { value: false, source: 'code' }
};

describe('pickViewComponent', () => {
  const List = 'List';
  const Alt = 'Alt';

  it('picks List when there is no flag at all', () => {
    const entry: ViewRegistryEntry<string> = { List, Alt };
    expect(pickViewComponent(entry, FLAGS_ON)).toBe(List);
  });

  it('picks List when the flag is off', () => {
    const entry: ViewRegistryEntry<string> = { flag: 'view.kanban', List, Alt };
    expect(pickViewComponent(entry, FLAGS_OFF)).toBe(List);
  });

  it('picks Alt when the flag is on and an Alt is given', () => {
    const entry: ViewRegistryEntry<string> = { flag: 'view.kanban', List, Alt };
    expect(pickViewComponent(entry, FLAGS_ON)).toBe(Alt);
  });

  it('picks List when the flag is on but no Alt exists yet (K1 has not shipped)', () => {
    const entry: ViewRegistryEntry<string> = { flag: 'view.kanban', List };
    expect(pickViewComponent(entry, FLAGS_ON)).toBe(List);
  });
});

describe('menu item guards', () => {
  it('isMenuItemVisible: no flag is always visible', () => {
    expect(isMenuItemVisible({}, FLAGS_OFF)).toBe(true);
  });

  it('isMenuItemVisible: an off flag hides it, an on flag shows it', () => {
    expect(isMenuItemVisible({ flag: 'view.kanban' }, FLAGS_OFF)).toBe(false);
    expect(isMenuItemVisible({ flag: 'view.kanban' }, FLAGS_ON)).toBe(true);
  });

  it('filterVisibleMenuItems: drops items whose flag is off, keeps the rest in order', () => {
    const items = [
      { id: 'always' },
      { id: 'kanban-only', flag: 'view.kanban' as FlagKey },
      { id: 'eisenhower-only', flag: 'view.eisenhower' as FlagKey }
    ];
    expect(filterVisibleMenuItems(items, FLAGS_ON).map(i => i.id)).toEqual([
      'always',
      'kanban-only'
    ]);
    expect(filterVisibleMenuItems(items, FLAGS_OFF).map(i => i.id)).toEqual(['always']);
  });
});

describe('filterGuardedBindings', () => {
  it('keeps a plain handler unconditionally', () => {
    const handler = () => {};
    const result = filterGuardedBindings({ KeyN: handler }, FLAGS_OFF);
    expect(result.KeyN).toBe(handler);
  });

  it('keeps a guarded binding whose flag is on, unwrapped to a plain handler', () => {
    const handler = () => {};
    const result = filterGuardedBindings({ KeyB: { handler, flag: 'view.kanban' } }, FLAGS_ON);
    expect(result.KeyB).toBe(handler);
  });

  it('omits a guarded binding entirely when its flag is off — the combo key is absent, not a no-op', () => {
    const handler = () => {};
    const result = filterGuardedBindings({ KeyB: { handler, flag: 'view.kanban' } }, FLAGS_OFF);
    expect('KeyB' in result).toBe(false);
  });

  it('mixes plain and guarded bindings in the same map', () => {
    const always = () => {};
    const guarded = () => {};
    const result = filterGuardedBindings(
      { KeyN: always, KeyB: { handler: guarded, flag: 'view.kanban' } },
      FLAGS_OFF
    );
    expect(result).toEqual({ KeyN: always });
  });
});
