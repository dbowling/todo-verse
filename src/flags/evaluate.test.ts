import { describe, expect, it } from 'vitest';
import { evaluateFlag, evaluateFlags, type EvaluateInputs } from './evaluate';
import type { FlagDefinition, FlagKey } from './registry';

const definition: FlagDefinition = { default: false, description: 'test flag' };
const definitionDefaultOn: FlagDefinition = { default: true, description: 'test flag, default on' };

describe('evaluateFlag', () => {
  it('falls back to the code default when no tier has an entry', () => {
    expect(evaluateFlag('view.kanban' as FlagKey, definition, {})).toEqual({
      value: false,
      source: 'code'
    });
    expect(evaluateFlag('view.kanban' as FlagKey, definitionDefaultOn, {})).toEqual({
      value: true,
      source: 'code'
    });
  });

  it('a missing key in a tier falls through to the next tier, not to false', () => {
    const inputs: EvaluateInputs = { system: {}, user: {}, dev: {} };
    expect(evaluateFlag('view.kanban' as FlagKey, definitionDefaultOn, inputs)).toEqual({
      value: true,
      source: 'code'
    });
  });

  it('the system default wins over the code default', () => {
    const inputs: EvaluateInputs = { system: { 'view.kanban': true } };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: true,
      source: 'system'
    });
  });

  it('the user override wins over the system default', () => {
    const inputs: EvaluateInputs = {
      system: { 'view.kanban': true },
      user: { 'view.kanban': false }
    };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: false,
      source: 'user'
    });
  });

  it('the user override wins over the code default even with no system entry', () => {
    const inputs: EvaluateInputs = { user: { 'view.kanban': true } };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: true,
      source: 'user'
    });
  });

  it('the dev override wins over the user override', () => {
    const inputs: EvaluateInputs = {
      system: { 'view.kanban': false },
      user: { 'view.kanban': false },
      dev: { 'view.kanban': true }
    };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: true,
      source: 'dev'
    });
  });

  it('the dev override wins over the system default with no user entry', () => {
    const inputs: EvaluateInputs = {
      system: { 'view.kanban': false },
      dev: { 'view.kanban': true }
    };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: true,
      source: 'dev'
    });
  });

  it('the dev override wins over the code default with no user or system entry', () => {
    const inputs: EvaluateInputs = { dev: { 'view.kanban': true } };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: true,
      source: 'dev'
    });
  });

  it('every tier present, dev still wins (full precedence chain)', () => {
    const inputs: EvaluateInputs = {
      dev: { 'view.kanban': false },
      user: { 'view.kanban': true },
      system: { 'view.kanban': true }
    };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: false,
      source: 'dev'
    });
  });

  it('ignores a server/dev key the registry does not know about', () => {
    // evaluateFlag only ever looks up the key it's given; an unrelated key present in a tier's map
    // (e.g. a flag the server has that this build's registry hasn't caught up with) is never read.
    const inputs: EvaluateInputs = {
      system: { 'view.unknown': true },
      user: { 'view.unknown': true },
      dev: { 'view.unknown': true }
    };
    expect(evaluateFlag('view.kanban' as FlagKey, definition, inputs)).toEqual({
      value: false,
      source: 'code'
    });
  });
});

describe('evaluateFlags', () => {
  const registry: Record<FlagKey, FlagDefinition> = {
    'view.kanban': { default: false, description: 'kanban' },
    'view.eisenhower': { default: false, description: 'eisenhower' },
    'item.commitments': { default: false, description: 'commitments' },
    'area.focus': { default: false, description: 'areas' }
  };

  it('evaluates every registered key independently', () => {
    const inputs: EvaluateInputs = {
      system: { 'view.kanban': true },
      user: { 'view.eisenhower': true }
    };
    expect(evaluateFlags(registry, inputs)).toEqual({
      'view.kanban': { value: true, source: 'system' },
      'view.eisenhower': { value: true, source: 'user' },
      'item.commitments': { value: false, source: 'code' },
      'area.focus': { value: false, source: 'code' }
    });
  });

  it('ignores unknown keys in the inputs and returns only registered keys', () => {
    const inputs: EvaluateInputs = {
      system: { 'view.matrix': true }
    };
    const result = evaluateFlags(registry, inputs);
    expect(Object.keys(result)).toEqual([
      'view.kanban',
      'view.eisenhower',
      'item.commitments',
      'area.focus'
    ]);
    expect(result['view.kanban']).toEqual({ value: false, source: 'code' });
    expect(result['view.eisenhower']).toEqual({ value: false, source: 'code' });
  });

  it("missing keys across every tier fall back to each flag's own code default", () => {
    const registryWithMixedDefaults: Record<FlagKey, FlagDefinition> = {
      'view.kanban': { default: true, description: 'kanban' },
      'view.eisenhower': { default: false, description: 'eisenhower' },
      'item.commitments': { default: false, description: 'commitments' },
      'area.focus': { default: false, description: 'areas' }
    };
    expect(evaluateFlags(registryWithMixedDefaults, {})).toEqual({
      'view.kanban': { value: true, source: 'code' },
      'view.eisenhower': { value: false, source: 'code' },
      'item.commitments': { value: false, source: 'code' },
      'area.focus': { value: false, source: 'code' }
    });
  });
});
