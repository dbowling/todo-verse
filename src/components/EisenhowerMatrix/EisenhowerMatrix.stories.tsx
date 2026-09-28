import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays, startOfDay } from 'date-fns';
import { expect, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { Importance } from './matrixModel';
import type { Task } from '../../models/types';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { EisenhowerMatrix } from './EisenhowerMatrix';
import { MockImportanceProvider } from './MockImportanceProvider';
import { matrixScheduleItems } from './matrixItems';

// E2 (VIEWS_SPEC.md §2.3, EM13): the matrix on its own, fed a fixed item list and mock importance. The
// Storybook decorator already mounts a `MockImportanceProvider` seeded with `sampleImportance`; stories
// that need other values nest their own.

const now = new Date();

const meta: Meta<typeof EisenhowerMatrix> = {
  title: 'Components/EisenhowerMatrix',
  component: EisenhowerMatrix,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters,
    flags: { 'item.commitments': true }
  },
  args: {
    items: matrixScheduleItems('all', sampleData, now),
    data: sampleData,
    now
  }
};

export default meta;

type Story = StoryObj<typeof EisenhowerMatrix>;

function count(canvasElement: HTMLElement, cell: string): number {
  return Number(within(canvasElement).getByTestId(`matrix-count-${cell}`).textContent);
}

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const label of ['Do', 'Schedule', 'Delegate', 'Eliminate', 'Unsorted']) {
      expect(canvas.getByText(label)).toBeInTheDocument();
    }

    // `tsktaxdocs00000` is overdue (urgent) and committed in the sample importance: Do, with its badge.
    const doCell = canvas.getByTestId('matrix-cell-do');
    expect(within(doCell).getByTestId('kanban-card-tsktaxdocs00000')).toBeInTheDocument();
    expect(within(doCell).getByRole('img', { name: /^Committed, due/ })).toBeInTheDocument();

    // Important, no deadline: Schedule. Not important, no deadline: Eliminate. Undecided: the tray.
    expect(
      within(canvas.getByTestId('matrix-cell-schedule')).getByTestId('kanban-card-tskstandup00000')
    ).toBeInTheDocument();
    expect(
      within(canvas.getByTestId('matrix-cell-eliminate')).getByTestId('kanban-card-tskbirthday0000')
    ).toBeInTheDocument();
    expect(
      within(canvas.getByTestId('matrix-cell-unsorted')).getByTestId('kanban-card-tskreplysarah00')
    ).toBeInTheDocument();

    expect(count(canvasElement, 'do')).toBe(1);
    expect(count(canvasElement, 'delegate')).toBe(0);
  }
};

// EM14: `item.commitments` off — the committed task is just an important one: same quadrant, no badge.
export const CommitmentsOff: Story = {
  parameters: { flags: { 'item.commitments': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const doCell = canvas.getByTestId('matrix-cell-do');
    expect(within(doCell).getByTestId('kanban-card-tsktaxdocs00000')).toBeInTheDocument();
    expect(canvas.queryByRole('img', { name: /^Committed/ })).toBeNull();
  }
};

// EM14: committed-first sorting inside a cell follows the flag. Two important tasks with a far deadline
// (so both are in Schedule); the second is committed, so it leads only while the flag is on.
const soonCommitted: Task[] = [
  {
    ...(sampleData.tasks[0] as Task),
    id: 'tskcmtplain0000',
    name: 'Plain',
    order: 'a0',
    deadline: addDays(startOfDay(now), 9),
    isInbox: false,
    when: 'anytime',
    tagIds: []
  },
  {
    ...(sampleData.tasks[0] as Task),
    id: 'tskcmtpromise00',
    name: 'Promise',
    order: 'a1',
    deadline: addDays(startOfDay(now), 9),
    isInbox: false,
    when: 'anytime',
    tagIds: []
  }
];
const cmtImportance: Record<string, Importance> = {
  tskcmtplain0000: 'important',
  tskcmtpromise00: 'committed'
};

function scheduleOrder(canvasElement: HTMLElement): string[] {
  return [
    ...canvasElement.querySelectorAll('[data-testid="matrix-cell-schedule"] .c-kanban-card__title')
  ].map(node => node.textContent ?? '');
}

export const CommittedSortsFirstWhenOn: Story = {
  args: { items: soonCommitted, data: { ...sampleData, tasks: soonCommitted } },
  decorators: [
    Story => (
      <MockImportanceProvider initial={cmtImportance}>
        <Story />
      </MockImportanceProvider>
    )
  ],
  play: async ({ canvasElement }) => {
    expect(scheduleOrder(canvasElement)).toEqual(['Promise', 'Plain']);
  }
};

export const CommittedDoesNotSortFirstWhenOff: Story = {
  ...CommittedSortsFirstWhenOn,
  parameters: { flags: { 'item.commitments': false } },
  play: async ({ canvasElement }) => {
    expect(scheduleOrder(canvasElement)).toEqual(['Plain', 'Promise']);
    expect(within(canvasElement).queryByRole('img', { name: /^Committed/ })).toBeNull();
  }
};

const oneImportant: Record<string, Importance> = { tskstandup00000: 'important' };

export const EmptyCells: Story = {
  args: { items: sampleData.tasks.filter(task => task.id === 'tskstandup00000') },
  decorators: [
    Story => (
      <MockImportanceProvider initial={oneImportant}>
        <Story />
      </MockImportanceProvider>
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Nothing urgent and important')).toBeInTheDocument();
    expect(canvas.getByText('Nothing to hand off')).toBeInTheDocument();
    expect(canvas.getByText('Nothing to let go of')).toBeInTheDocument();
    expect(canvas.getByText('Everything is sorted')).toBeInTheDocument();
    expect(count(canvasElement, 'schedule')).toBe(1);
  }
};

const template = sampleData.tasks[0] as Task;
const manyTasks: Task[] = Array.from({ length: 40 }, (_, index) => ({
  ...template,
  id: `tskmany${String(index).padStart(8, '0')}`,
  name: `Task number ${index + 1}`,
  order: `a${String(index).padStart(3, '0')}`,
  isInbox: false,
  when: 'anytime',
  deadline: index % 2 === 0 ? startOfDay(now) : addDays(now, 5),
  tagIds: []
}));
const manyImportance: Record<string, Importance> = Object.fromEntries(
  manyTasks.map((task, index): [string, Importance] => [
    task.id,
    index % 5 === 0 ? null : index % 3 === 0 ? 'notImportant' : 'important'
  ])
);

export const ManyItems: Story = {
  args: { items: manyTasks, data: { ...sampleData, tasks: manyTasks } },
  decorators: [
    Story => (
      <MockImportanceProvider initial={manyImportance}>
        <Story />
      </MockImportanceProvider>
    )
  ],
  play: async ({ canvasElement }) => {
    const total = ['do', 'schedule', 'delegate', 'eliminate', 'unsorted'].reduce(
      (sum, cell) => sum + count(canvasElement, cell),
      0
    );
    expect(total).toBe(40);
    // Cells scroll on their own instead of growing without bound.
    const body = canvasElement.querySelector('.c-matrix-cell--schedule .c-matrix-cell__body')!;
    expect(body.scrollHeight).toBeGreaterThanOrEqual(body.clientHeight);
  }
};

const urgentTasks: Task[] = manyTasks.slice(0, 4).map((task, index) => ({
  ...task,
  name: `Waiting for triage ${index + 1}`,
  deadline: index < 3 ? startOfDay(addDays(now, -index)) : addDays(now, 3)
}));

// VIEWS_SPEC.md §2.3: undecided items sit in the tray, "marked when urgent".
export const UrgentUnsorted: Story = {
  args: { items: urgentTasks, data: { ...sampleData, tasks: urgentTasks } },
  decorators: [
    Story => (
      <MockImportanceProvider initial={{}}>
        <Story />
      </MockImportanceProvider>
    )
  ],
  play: async ({ canvasElement }) => {
    const tray = within(canvasElement.querySelector('.c-matrix__tray') as HTMLElement);
    expect(tray.getAllByText('Urgent')).toHaveLength(3);
    expect(count(canvasElement, 'unsorted')).toBe(4);
    expect(count(canvasElement, 'do')).toBe(0);
  }
};

export const Mobile: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Compact: the tray goes on top and the quadrants stack in one column.
    const tray = canvas.getByTestId('matrix-cell-unsorted').getBoundingClientRect();
    const doCell = canvas.getByTestId('matrix-cell-do').getBoundingClientRect();
    const schedule = canvas.getByTestId('matrix-cell-schedule').getBoundingClientRect();
    expect(tray.top).toBeLessThan(doCell.top);
    expect(schedule.top).toBeGreaterThan(doCell.top);
    expect(schedule.left).toBe(doCell.left);
  }
};
