import { describe, expect, it } from 'vitest';
import type { Item } from '../models/types';
import {
  insertionLineTop,
  sameBoardDropSlot,
  slotForPointer,
  upcomingHonoursPosition
} from './boardPosition';

const item = (id: string, upcomingAt: Date | null) => ({ id, upcomingAt }) as unknown as Item;

describe('insertionLineTop', () => {
  it('sits mid-gap between two cards', () => {
    expect(insertionLineTop(100, 92, 4)).toBe(96);
  });
  it('sits half a gap above the first card and below the last', () => {
    expect(insertionLineTop(50, undefined, 4)).toBe(46);
    expect(insertionLineTop(undefined, 200, 4)).toBe(204);
  });
  it('uses the fallback for an empty column', () => {
    expect(insertionLineTop(undefined, undefined, 4)).toBe(4);
  });
});

describe('sameBoardDropSlot', () => {
  it('compares column and neighbours', () => {
    const a = { columnId: 'today', position: { beforeId: 'b', afterId: 'a' } };
    expect(
      sameBoardDropSlot(a, { columnId: 'today', position: { beforeId: 'b', afterId: 'a' } })
    ).toBe(true);
    expect(
      sameBoardDropSlot(a, { columnId: 'today', position: { beforeId: 'c', afterId: 'a' } })
    ).toBe(false);
    expect(sameBoardDropSlot(a, null)).toBe(false);
    expect(sameBoardDropSlot(null, null)).toBe(true);
  });
});

describe('upcomingHonoursPosition', () => {
  const day = new Date(2030, 0, 5, 9);
  const sameDay = new Date(2030, 0, 5, 18);
  const other = new Date(2030, 0, 9);
  const items = [item('a', sameDay), item('b', other)];
  const lookup = (id: string) => items.find(candidate => candidate.id === id);

  it('honours a slot next to a card of the same day', () => {
    expect(upcomingHonoursPosition({ afterId: 'a' }, [item('x', day)], lookup)).toBe(true);
  });
  it('ignores a slot among other days, or an item without a kept date', () => {
    expect(upcomingHonoursPosition({ afterId: 'b' }, [item('x', day)], lookup)).toBe(false);
    expect(upcomingHonoursPosition({ afterId: 'a' }, [item('x', null)], lookup)).toBe(false);
    expect(
      upcomingHonoursPosition({ afterId: 'a' }, [item('x', day), item('y', day)], lookup)
    ).toBe(false);
  });
});

describe('slotForPointer', () => {
  // Two cards 40px tall with an 8px gap: a spans 100–140 (mid 120), b spans 148–188 (mid 168).
  const cards = [
    { id: 'a', top: 100, bottom: 140 },
    { id: 'b', top: 148, bottom: 188 }
  ];

  it('goes before the first card when the pointer is above its middle', () => {
    expect(slotForPointer(90, cards)).toEqual({ beforeId: 'a', afterId: undefined });
    expect(slotForPointer(119, cards)).toEqual({ beforeId: 'a', afterId: undefined });
  });
  it('goes between two cards when the pointer is in the gap or near either edge of it', () => {
    expect(slotForPointer(125, cards)).toEqual({ beforeId: 'b', afterId: 'a' });
    expect(slotForPointer(144, cards)).toEqual({ beforeId: 'b', afterId: 'a' });
    expect(slotForPointer(160, cards)).toEqual({ beforeId: 'b', afterId: 'a' });
  });
  it('goes after the last card when the pointer is below its middle or in the empty space under it', () => {
    expect(slotForPointer(170, cards)).toEqual({ afterId: 'b' });
    expect(slotForPointer(400, cards)).toEqual({ afterId: 'b' });
  });
  it('has no bounds in an empty column', () => {
    expect(slotForPointer(100, [])).toEqual({});
  });
});
