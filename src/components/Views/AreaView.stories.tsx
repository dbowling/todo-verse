import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { AREA_WORK_ID, sampleData } from '../../fixtures/sampleData';
import { withAreaProjects } from '../../fixtures/areaViewData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AreaView } from './AreaView';

// AF4 (AREAS_AND_OKRS.md §3.1, §3.2, AO25): the area view on its own (the full-shell stories, with the
// sidebar, drags and the compact layout, are in `AppContainer.Areas.stories.tsx`). No Ember original.

const areaData = withAreaProjects(sampleData);

const meta: Meta<typeof AreaView> = {
  title: 'Views/AreaView',
  component: AreaView,
  args: { areaId: AREA_WORK_ID },
  parameters: {
    layout: 'fullscreen',
    things: {
      initialData: areaData,
      initialView: { area: AREA_WORK_ID }
    } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof AreaView>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Daily stand-up meeting')).toBeInTheDocument();
    expect(canvasElement.querySelector('.c-folder__title-text')).toHaveTextContent('Work');
    expect(canvas.getByText('Website Redesign')).toBeInTheDocument();
  }
};

export const CommittedFirst: Story = {
  parameters: { flags: { 'area.focus': true, 'item.commitments': true } },
  play: async ({ canvasElement }) => {
    const names = Array.from(canvasElement.querySelectorAll('.c-folder__group-text')).map(
      el => el.textContent
    );
    await within(canvasElement).findByText('Send the board update');
    expect(names).toEqual(['Quarterly Planning', 'Website Redesign']);
  }
};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: {
        ...areaData,
        tags: [
          ...areaData.tags,
          { id: 'taghealth000000', name: 'Health', isArea: true, areaOrder: 'a2' }
        ]
      },
      initialView: { area: 'taghealth000000' }
    } satisfies ThingsStoryParameters
  },
  args: { areaId: 'taghealth000000' },
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText('Create a new to-do')).toBeInTheDocument();
  }
};
