// The dev menu's "Feature flags" panel (roadmap F3, FEATURE_FLAGS.md FF4): lists every registered flag
// with its effective value and source, plus a per-device Default/On/Off override control. Development
// builds and Storybook only — `DevMenu` (its only real call site) is itself guarded by
// `import.meta.env.DEV`; Storybook feeds it directly for FF5's toolbar-independent stories.

import { useContext } from 'react';
import type { FlagResult, FlagSource } from '../evaluate';
import type { DevOverrideValue } from '../sources/devOverrides';
import { flagKeys, registry, type FlagKey } from '../registry';
import { useFlags } from '../useFlag';
import { FlagsControlContext } from '../FlagsRoot';

const NOOP_GET_OVERRIDE = (): DevOverrideValue => 'default';
const NOOP_SET_OVERRIDE = (): void => {};

const SOURCE_LABELS: Record<FlagSource, string> = {
  dev: 'dev override',
  user: 'user override',
  system: 'system default',
  code: 'code default'
};

const OVERRIDE_OPTIONS: DevOverrideValue[] = ['default', 'on', 'off'];

export interface FeatureFlagsPanelProps {
  /** Every registered flag's evaluated `{ value, source }`. Defaults to `useFlags()` (the real app); a
   * story passes a fixed map instead so each source tier can be shown without wiring a whole provider
   * tree per case. */
  flags?: Record<FlagKey, FlagResult>;
  /** The current dev-override control value per key, and the setter that persists a change. Defaults to
   * the real app's `FlagsRoot` (via `FlagsControlContext`); a story passes its own so `FlagOn`/`FlagOff`-
   * style cases don't need a `<FlagsRoot>` in the tree (Storybook wraps stories in a bare
   * `FeatureFlagsProvider` instead, per `.storybook/preview.tsx`). */
  getDevOverride?: (key: FlagKey) => DevOverrideValue;
  setDevOverride?: (key: FlagKey, value: DevOverrideValue) => void;
}

export function FeatureFlagsPanel(props: FeatureFlagsPanelProps) {
  const contextFlags = useFlags();
  // `useContext` (not a throwing hook): Storybook stories render this panel without a `<FlagsRoot>` in the
  // tree at all, always supplying their own `getDevOverride`/`setDevOverride` props instead — `context` is
  // only ever consulted as a fallback for the real app.
  const context = useContext(FlagsControlContext);
  const flags = props.flags ?? contextFlags;
  const getDevOverride = props.getDevOverride ?? context?.getDevOverride ?? NOOP_GET_OVERRIDE;
  const setDevOverride = props.setDevOverride ?? context?.setDevOverride ?? NOOP_SET_OVERRIDE;

  return (
    <div className="c-feature-flags-panel">
      <table className="c-feature-flags-panel__table">
        <thead>
          <tr>
            <th>Flag</th>
            <th>Description</th>
            <th>Value</th>
            <th>Source</th>
            <th>Dev override</th>
          </tr>
        </thead>
        <tbody>
          {flagKeys.map(key => {
            const result = flags[key];
            const current = getDevOverride(key);
            return (
              <tr key={key} data-testid={`feature-flag-row-${key}`}>
                <td className="c-feature-flags-panel__key">
                  <code>{key}</code>
                </td>
                <td className="c-feature-flags-panel__description">{registry[key].description}</td>
                <td
                  className="c-feature-flags-panel__value"
                  data-testid={`feature-flag-value-${key}`}
                >
                  {result.value ? 'On' : 'Off'}
                </td>
                <td
                  className="c-feature-flags-panel__source"
                  data-testid={`feature-flag-source-${key}`}
                >
                  {SOURCE_LABELS[result.source]}
                </td>
                <td className="c-feature-flags-panel__override">
                  <div
                    className="c-feature-flags-panel__override-group"
                    role="group"
                    aria-label={`${key} dev override`}
                  >
                    {OVERRIDE_OPTIONS.map(option => (
                      <button
                        key={option}
                        type="button"
                        className="c-feature-flags-panel__override-button"
                        aria-pressed={current === option}
                        onClick={() => setDevOverride(key, option)}
                      >
                        {option === 'default' ? 'Default' : option === 'on' ? 'On' : 'Off'}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default FeatureFlagsPanel;
