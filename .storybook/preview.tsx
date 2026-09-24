import type { Preview } from '@storybook/react-vite';
import type { ThingsData, View } from '../src/models/types';
import { ThingsProvider } from '../src/state';
import '../src/styles/index.css';

export interface ThingsStoryParameters {
  initialData?: ThingsData;
  initialView?: View;
}

const preview: Preview = {
  parameters: {
    layout: 'padded',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i
      }
    }
  },
  decorators: [
    (Story, context) => {
      const things = context.parameters.things as ThingsStoryParameters | undefined;
      const { initialData, initialView } = things ?? {};

      return (
        <ThingsProvider initialData={initialData} initialView={initialView}>
          <Story />
        </ThingsProvider>
      );
    }
  ]
};

export default preview;
