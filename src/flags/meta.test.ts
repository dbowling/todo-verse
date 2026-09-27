import { describe, expect, it } from 'vitest';
import { resolveFlagMeta, resolveFlagMetas } from './meta';
import type { FlagDefinition, FlagKey } from './registry';

const optIn: FlagDefinition = {
  default: false,
  description: 'test flag',
  userOptIn: true,
  title: 'Registry title',
  details: 'Registry details.'
};
const adminOnly: FlagDefinition = { default: false, description: 'admin-only test flag' };

describe('resolveFlagMeta', () => {
  it('is undefined for an admin-only flag with no server opinion', () => {
    expect(resolveFlagMeta(adminOnly, undefined)).toBeUndefined();
  });

  it('falls back to the registry copy when the server has no meta yet', () => {
    expect(resolveFlagMeta(optIn, undefined)).toEqual({
      userOptIn: true,
      title: 'Registry title',
      details: 'Registry details.'
    });
  });

  it("the server's userOptIn/title/details each win field-by-field over the registry", () => {
    expect(
      resolveFlagMeta(optIn, { title: 'Server title', details: 'Server details.', userOptIn: true })
    ).toEqual({ userOptIn: true, title: 'Server title', details: 'Server details.' });
  });

  it('the server can mark a registry-opt-in flag admin-only', () => {
    expect(resolveFlagMeta(optIn, { userOptIn: false })).toBeUndefined();
  });

  it('the server can mark a registry admin-only flag opt-in, given a title/details', () => {
    expect(
      resolveFlagMeta(adminOnly, { userOptIn: true, title: 'New', details: 'New details.' })
    ).toEqual({ userOptIn: true, title: 'New', details: 'New details.' });
  });

  it('is undefined when opt-in but missing a title or details in both tiers', () => {
    expect(resolveFlagMeta(adminOnly, { userOptIn: true })).toBeUndefined();
    expect(resolveFlagMeta(adminOnly, { userOptIn: true, title: 'New' })).toBeUndefined();
  });
});

describe('resolveFlagMetas', () => {
  it('only includes opt-in keys, resolved per key', () => {
    const registry = {
      'view.kanban': optIn,
      'view.eisenhower': adminOnly
    } as unknown as Record<FlagKey, FlagDefinition>;

    expect(resolveFlagMetas(registry, {})).toEqual({
      'view.kanban': { userOptIn: true, title: 'Registry title', details: 'Registry details.' }
    });
  });
});
