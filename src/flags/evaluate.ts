import type { FlagDefinition, FlagKey } from './registry';

/** Where an evaluated flag's value came from (FF3's precedence order, highest first). */
export type FlagSource = 'dev' | 'user' | 'system' | 'code';

export interface FlagResult {
  value: boolean;
  source: FlagSource;
}

/** A sparse map of flag key -> value, as it comes from a tier's source (the dev menu, a user's
 * `user_feature_flags` overrides, or `feature_flags` system defaults). A key absent from the map means
 * "this tier has no opinion" (falls through to the next tier), not `false` — see `evaluateFlag`. Keys
 * the registry doesn't know about are present in these maps only when the server has flags this build's
 * registry hasn't caught up with yet; `evaluateFlag`/`evaluateFlags` never read them, since they only
 * ever look up registry keys (FEATURE_FLAGS.md §3: "Server keys not in the registry are ignored"). */
export type FlagValues = Partial<Record<string, boolean>>;

export interface EvaluateInputs {
  /** Device-local override (FF4). Development builds and Storybook only. */
  dev?: FlagValues;
  /** This user's `user_feature_flags` override. */
  user?: FlagValues;
  /** The `feature_flags` system-wide default. */
  system?: FlagValues;
}

/** Pure evaluation of one flag per FEATURE_FLAGS.md FF3: dev override -> user override -> system
 * default -> code default. The first tier that has an entry for `key` wins, in that order. */
export function evaluateFlag(
  key: FlagKey,
  definition: FlagDefinition,
  inputs: EvaluateInputs
): FlagResult {
  if (inputs.dev && key in inputs.dev) {
    return { value: Boolean(inputs.dev[key]), source: 'dev' };
  }
  if (inputs.user && key in inputs.user) {
    return { value: Boolean(inputs.user[key]), source: 'user' };
  }
  if (inputs.system && key in inputs.system) {
    return { value: Boolean(inputs.system[key]), source: 'system' };
  }
  return { value: definition.default, source: 'code' };
}

/** `evaluateFlag` for every key in `registry`, keyed the same way. */
export function evaluateFlags(
  registry: Record<FlagKey, FlagDefinition>,
  inputs: EvaluateInputs
): Record<FlagKey, FlagResult> {
  const result = {} as Record<FlagKey, FlagResult>;
  for (const key of Object.keys(registry) as FlagKey[]) {
    result[key] = evaluateFlag(key, registry[key], inputs);
  }
  return result;
}
