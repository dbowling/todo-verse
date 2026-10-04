import type { ReactNode } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { FlagKey } from '../../flags/registry';
import { fade } from '../../motion';

// The "Ways of working" Settings section (roadmap F7/F8, FEATURE_FLAGS.md §6): one card per opt-in
// flag, framed as customizing how the app works rather than as an experiment. Pure and props-driven —
// F7's mockup feeds it sample data in local state; F8's `useWaysOfWorking` (`src/flags/`) feeds it the
// live PocketBase-backed values and writes.

export interface WaysOfWorkingFlag {
  key: FlagKey;
  title: string;
  details: string;
  /** The effective value (FF3's precedence order) — what the switch shows. */
  value: boolean;
  /** Whether this user has an explicit override (`source === 'user'`); false means "using the
   * default" (system or code), which shows the "Default" hint instead of "Use default". */
  hasOverride: boolean;
}

export interface WaysOfWorkingProps {
  flags: WaysOfWorkingFlag[];
  onToggle(key: FlagKey, enabled: boolean): void;
  onUseDefault(key: FlagKey): void;
  /** Disables every switch — no connection to write through (FEATURE_FLAGS.md §6: "It needs a
   * connection"). */
  disabled?: boolean;
  /** Shown next to the intro line while `disabled`. Defaults to FEATURE_FLAGS.md §6's own wording. */
  disabledReason?: string;
  /** A failed save's message, per flag key (F8) — shown inline on that flag's card, never blocking the
   * others. */
  errors?: Partial<Record<FlagKey, string>>;
  /** Replaces the whole section with this message instead of any cards — local mode (`VITE_SYNC=local`,
   * F8), where there's no account to hold an override at all. `flags`/handlers are ignored. */
  unavailableReason?: string;
  /** A feature's own settings, rendered under its card's switch while that flag's `value` is true
   * (PREFERENCES.md PR8, PR9: hidden, never cleared, when off). Not disabled by `disabled`: preferences
   * work offline. */
  settings?: Partial<Record<FlagKey, ReactNode>>;
}

export function WaysOfWorking({
  flags,
  onToggle,
  onUseDefault,
  disabled,
  disabledReason,
  errors,
  unavailableReason,
  settings
}: WaysOfWorkingProps) {
  return (
    <section className="c-ways-of-working">
      <p className="c-ways-of-working__intro">Choose how Toverse works for you.</p>

      {unavailableReason ? (
        <p className="c-ways-of-working__unavailable">{unavailableReason}</p>
      ) : (
        <>
          {disabled && (
            <p className="c-ways-of-working__offline">
              {disabledReason ?? "Available when you're online."}
            </p>
          )}

          <ul className="c-ways-of-working__list">
            <AnimatePresence initial={false}>
              {flags.map(flag => (
                <m.li
                  key={flag.key}
                  className="c-ways-of-working__card"
                  variants={fade}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  data-testid={`ways-of-working-card-${flag.key}`}
                >
                  <div className="c-ways-of-working__card-body">
                    <div className="c-ways-of-working__card-text">
                      <div className="c-ways-of-working__title">{flag.title}</div>
                      <p className="c-ways-of-working__details">{flag.details}</p>

                      {errors?.[flag.key] && (
                        <p className="c-ways-of-working__error" role="alert">
                          {errors[flag.key]}
                        </p>
                      )}

                      {flag.hasOverride ? (
                        <button
                          type="button"
                          className="c-ways-of-working__use-default"
                          onClick={() => onUseDefault(flag.key)}
                          disabled={disabled}
                        >
                          Use default
                        </button>
                      ) : (
                        <span className="c-ways-of-working__default-hint">Default</span>
                      )}
                    </div>

                    {flag.value && settings?.[flag.key] && (
                      <div className="c-ways-of-working__settings">{settings[flag.key]}</div>
                    )}
                  </div>

                  <label
                    className="c-ways-of-working__switch"
                    aria-label={flag.title}
                    data-testid={`ways-of-working-switch-${flag.key}`}
                  >
                    <input
                      type="checkbox"
                      role="switch"
                      aria-checked={flag.value}
                      checked={flag.value}
                      disabled={disabled}
                      onChange={event => onToggle(flag.key, event.target.checked)}
                    />
                    <span className="c-ways-of-working__switch-track" aria-hidden="true" />
                  </label>
                </m.li>
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
    </section>
  );
}

export default WaysOfWorking;
