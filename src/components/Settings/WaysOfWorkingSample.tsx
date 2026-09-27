import { useState } from 'react';
import type { FlagKey } from '../../flags/registry';
import { WaysOfWorking, type WaysOfWorkingFlag } from './WaysOfWorking';

// F7 mockup wiring: sample data in local state, standing in for F8's live PocketBase source
// (`useWaysOfWorking`, `src/flags/`). Matches the two opt-in flags the F6 migration seeds
// (`view.kanban`/`view.eisenhower`) so the mockup and the real thing show the same copy.
//
// Replaced by F8's live-connected component at this same call site (`AppContainer.tsx`) — kept as its
// own file/export rather than inlined so that swap is a one-line import change.

const SAMPLE_FLAGS: WaysOfWorkingFlag[] = [
  {
    key: 'view.kanban' as FlagKey,
    title: 'Board view',
    details:
      'See your to-dos as columns you drag between, instead of one long list. Handy for projects ' +
      'with a clear left-to-right flow, like a pipeline of stages.',
    value: false,
    hasOverride: false
  },
  {
    key: 'view.eisenhower' as FlagKey,
    title: 'Priority matrix',
    details:
      'Sort your to-dos into a grid by urgency and importance, so the ones that are both stand out ' +
      'from the ones that are neither. Good for a quick gut-check on where to spend today.',
    value: false,
    hasOverride: false
  }
];

export function WaysOfWorkingSample() {
  const [flags, setFlags] = useState<WaysOfWorkingFlag[]>(SAMPLE_FLAGS);

  return (
    <WaysOfWorking
      flags={flags}
      onToggle={(key, enabled) =>
        setFlags(prev =>
          prev.map(flag =>
            flag.key === key ? { ...flag, value: enabled, hasOverride: true } : flag
          )
        )
      }
      onUseDefault={key =>
        setFlags(prev =>
          prev.map(flag =>
            flag.key === key ? { ...flag, value: false, hasOverride: false } : flag
          )
        )
      }
    />
  );
}

export default WaysOfWorkingSample;
