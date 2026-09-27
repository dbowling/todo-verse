// Opt-in flag metadata (roadmap F6/F7/F8, FEATURE_FLAGS.md §6 "Ways of working"): the user-facing
// `title`/`details` and the `userOptIn` bit itself, kept out of `evaluate.ts` because they aren't a
// per-tier boolean like a flag's value — there's exactly one copy of a flag's title/details, whichever
// tier (server or registry) supplies it. Pure and side-effect free, like `evaluate.ts`, so it's testable
// without a `FeatureFlagsProvider`/`FlagsRoot` in the tree.

import type { FlagDefinition, FlagKey } from './registry';

export interface FlagMeta {
  userOptIn: true;
  title: string;
  details: string;
}

/** The raw per-key fields a server `feature_flags` record can supply — `userOptIn` is a plain
 * `boolean` here (unlike the resolved `FlagMeta.userOptIn: true`) since the server can say a flag is
 * *not* opt-in, which `resolveFlagMeta` turns into `undefined` rather than into `{ userOptIn: false }`. */
export interface FlagMetaFields {
  userOptIn: boolean;
  title: string;
  details: string;
}

/** What the PocketBase source (F4/F6) can supply per key — a sparse map, same shape as `FlagValues`:
 * absent means "the server doesn't say," not "not opt-in." Built from `feature_flags`' own
 * `userOptIn`/`title`/`details` fields (`sources/pocketbase.ts`'s `mergeFlagRecords`). */
export type FlagMetaValues = Partial<Record<string, Partial<FlagMetaFields>>>;

/**
 * Resolves one key's opt-in metadata: the server's `feature_flags` record wins field-by-field over the
 * registry's fallback copy (F0's decision that admins can edit `title`/`details` without a code
 * deploy), and `undefined` means "not opt-in" (never shown on Ways of working) — an admin-only flag,
 * or an opt-in flag missing its copy in both tiers (misconfigured; treated as not-yet-ready to show
 * rather than shown with empty text).
 */
export function resolveFlagMeta(
  definition: FlagDefinition,
  serverMeta: Partial<FlagMetaFields> | undefined
): FlagMeta | undefined {
  const userOptIn = serverMeta?.userOptIn ?? definition.userOptIn ?? false;
  if (!userOptIn) return undefined;

  const title = serverMeta?.title ?? definition.title;
  const details = serverMeta?.details ?? definition.details;
  if (!title || !details) return undefined;

  return { userOptIn: true, title, details };
}

/** `resolveFlagMeta` for every key in `registry`, keyed the same way — only opt-in keys are present in
 * the result (FEATURE_FLAGS.md §6: "Admin-only flags never appear here"). */
export function resolveFlagMetas(
  registry: Record<FlagKey, FlagDefinition>,
  serverMeta: FlagMetaValues
): Partial<Record<FlagKey, FlagMeta>> {
  const result: Partial<Record<FlagKey, FlagMeta>> = {};
  for (const key of Object.keys(registry) as FlagKey[]) {
    const meta = resolveFlagMeta(registry[key], serverMeta[key]);
    if (meta) result[key] = meta;
  }
  return result;
}
