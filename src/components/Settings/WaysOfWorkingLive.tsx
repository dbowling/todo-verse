import type { ReactNode } from 'react';
import type { FlagKey } from '../../flags/registry';
import { useWaysOfWorking } from '../../flags/useWaysOfWorking';
import { WaysOfWorking } from './WaysOfWorking';

// F8: the live call site — replaces F7's `WaysOfWorkingSample` in `AppContainer.tsx`. Adapts
// `useWaysOfWorking`'s data/actions onto the presentational `WaysOfWorking` component; in local mode
// (`VITE_SYNC=local`) there's no account to hold an override, so the section explains that instead of
// showing any cards (FEATURE_FLAGS.md §6).

export function WaysOfWorkingLive({
  settings
}: {
  /** Feature settings slots, forwarded to `WaysOfWorking` (P1). */
  settings?: Partial<Record<FlagKey, ReactNode>>;
}) {
  const { flags, unavailable, offline, errors, setOverride, useDefault } = useWaysOfWorking();

  return (
    <WaysOfWorking
      flags={flags}
      onToggle={setOverride}
      onUseDefault={useDefault}
      disabled={offline}
      errors={errors}
      settings={settings}
      unavailableReason={
        unavailable
          ? 'Ways of working needs an account. Sign in to customize how Toverse works.'
          : undefined
      }
    />
  );
}

export default WaysOfWorkingLive;
