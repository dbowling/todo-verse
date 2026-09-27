import type { Preview } from '@storybook/react-vite';
import type { ThingsData, View } from '../src/models/types';
import { ThingsProvider } from '../src/state';
import { MotionProvider } from '../src/motion';
import type { FlagValues } from '../src/flags/evaluate';
import { FeatureFlagsProvider } from '../src/flags/FeatureFlagsProvider';
import { flagKeys, registry } from '../src/flags/registry';
import { memorySystemFlags, memoryUserFlags } from '../src/flags/sources/memory';
import '../src/styles/index.css';

export interface ThingsStoryParameters {
  initialData?: ThingsData;
  initialView?: View;
}

// MOBILE_SPEC.md §6 ("Storybook"). Compact stories set `globals: { viewport: { value: 'iphone16' } }`
// (or one of the other keys below). `@storybook/addon-vitest` reads `parameters.viewport.options` +
// `globals.viewport.value` and resizes the headless browser page to match (see
// `node_modules/@storybook/addon-vitest/dist/vitest-plugin/test-utils.js`'s `setViewport`), so this is
// also what makes `useLayout().compact` become `true` under `npm test` — no extra test setup needed.
const viewportOptions = {
  iphoneSE: {
    name: 'iPhone SE',
    styles: { width: '375px', height: '667px' },
    type: 'mobile' as const
  },
  iphone16: {
    name: 'iPhone 16',
    styles: { width: '393px', height: '852px' },
    type: 'mobile' as const
  },
  iphone16ProMax: {
    name: 'iPhone 16 Pro Max',
    styles: { width: '430px', height: '932px' },
    type: 'mobile' as const
  },
  ipadPortrait: {
    name: 'iPad (portrait)',
    styles: { width: '820px', height: '1180px' },
    type: 'tablet' as const
  }
};

// FEATURE_FLAGS.md §5: one toolbar item per registered flag (Default/On/Off), generated from the
// registry so a new flag gets a toolbar control for free. "Default" means "no override here" — the
// decorator below leaves the key out of `dev` entirely, falling through to the memory source's
// system/user tiers (or a story's `parameters.flags` pin) rather than forcing a value.
type FlagToolbarValue = 'default' | 'on' | 'off';

export const globalTypes = Object.fromEntries(
  flagKeys.map(key => [
    key,
    {
      name: key,
      description: registry[key].description,
      defaultValue: 'default' satisfies FlagToolbarValue,
      toolbar: {
        title: key,
        icon: 'beaker',
        items: [
          { value: 'default', title: 'Default' },
          { value: 'on', title: 'On' },
          { value: 'off', title: 'Off' }
        ] satisfies Array<{ value: FlagToolbarValue; title: string }>,
        dynamicTitle: true
      }
    }
  ])
);

const preview: Preview = {
  parameters: {
    layout: 'padded',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i
      }
    },
    viewport: {
      options: viewportOptions
    }
  },
  decorators: [
    (Story, context) => {
      const things = context.parameters.things as ThingsStoryParameters | undefined;
      const { initialData, initialView } = things ?? {};

      return (
        <MotionProvider>
          <ThingsProvider initialData={initialData} initialView={initialView}>
            <Story />
          </ThingsProvider>
        </MotionProvider>
      );
    },
    // Wraps every story in `FeatureFlagsProvider` with the memory source (FEATURE_FLAGS.md §5): the
    // `system`/`user` tiers start from `sources/memory.ts`, a story can pin its own `user` values via
    // `parameters.flags`, and the toolbar's per-flag Default/On/Off control (see `globalTypes` above)
    // supplies the top-priority `dev` tier — "Default" omits the key so it falls through instead of
    // forcing a value.
    (Story, context) => {
      const pinned = (context.parameters.flags as FlagValues | undefined) ?? {};
      const dev: FlagValues = {};
      for (const key of flagKeys) {
        const toolbarValue = context.globals[key] as FlagToolbarValue | undefined;
        if (toolbarValue === 'on') {
          dev[key] = true;
        } else if (toolbarValue === 'off') {
          dev[key] = false;
        }
      }

      return (
        <FeatureFlagsProvider
          system={memorySystemFlags}
          user={{ ...memoryUserFlags, ...pinned }}
          dev={dev}
        >
          <Story />
        </FeatureFlagsProvider>
      );
    }
  ]
};

export default preview;
