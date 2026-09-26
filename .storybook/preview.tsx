import type { Preview } from '@storybook/react-vite';
import type { ThingsData, View } from '../src/models/types';
import { ThingsProvider } from '../src/state';
import { MotionProvider } from '../src/motion';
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
    }
  ]
};

export default preview;
