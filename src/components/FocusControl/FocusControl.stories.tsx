import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { AREA_PERSONAL_ID, AREA_WORK_ID, sampleData, withAreas } from '../../fixtures/sampleData';
import { createMemoryDeviceState, focusKey } from '../../focus';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ThingsApp } from '../ThingsApp';

// AF3 (AREAS_AND_OKRS.md §3.3): the Focus control, ⌥0–⌥9 and per-device persistence, in the real app shell
// (the control needs `FocusProvider` and every list it scopes). `area.focus` is pinned on via
// `parameters.flags`; the base fixtures have no areas, `withAreas` opts in.

const areaData = withAreas(sampleData);

const meta: Meta<typeof ThingsApp> = {
  title: 'Components/FocusControl',
  component: ThingsApp,
  parameters: {
    layout: 'fullscreen',
    things: { initialData: areaData, initialView: 'today' } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof ThingsApp>;

const STAND_UP = 'Daily stand-up meeting'; // tagged Work
const GROCERIES = 'Submit tax documents'; // tagged Urgent and Errands, no area

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = await canvas.findByTestId('focus-control');
    expect(control).toHaveTextContent('All');
    expect(canvas.getByText(GROCERIES)).toBeInTheDocument();
  }
};

export const OnArea: Story = {
  args: { initialFocus: AREA_WORK_ID },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByTestId('focus-control')).toHaveTextContent('Work');
    expect(canvas.getByText(STAND_UP)).toBeInTheDocument();
    expect(canvas.queryByText(GROCERIES)).not.toBeInTheDocument();
  }
};

export const PickerOpen: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    (await body.findByTestId('focus-control')).click();

    const listbox = await body.findByRole('listbox', { name: 'Focus' });
    const options = within(listbox).getAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual(['✓All⌥0', 'Work⌥1', 'Personal⌥2']);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
  }
};

export const ChooseAreaScopesToday: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    expect(await canvas.findByText(GROCERIES)).toBeInTheDocument();

    (await body.findByTestId('focus-control')).click();
    (await body.findByRole('option', { name: /Work/ })).click();

    await waitFor(() => expect(canvas.queryByText(GROCERIES)).not.toBeInTheDocument());
    expect(await canvas.findByText(STAND_UP)).toBeInTheDocument();
    expect(canvas.getByTestId('focus-control')).toHaveTextContent('Work');
    await waitFor(() => expect(body.queryByRole('listbox')).not.toBeInTheDocument());
  }
};

export const ShortcutsSwitchFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = await canvas.findByTestId('focus-control');

    // `event.key` is a different character for ⌥+digit on macOS, so the binding matches `code`.
    fireEvent.keyDown(document.body, { code: 'Digit2', key: '€', altKey: true });
    await waitFor(() => expect(control).toHaveTextContent('Personal'));
    await waitFor(() => expect(canvas.queryByText(STAND_UP)).not.toBeInTheDocument());

    fireEvent.keyDown(document.body, { code: 'Digit1', key: '¡', altKey: true });
    await waitFor(() => expect(control).toHaveTextContent('Work'));
    expect(await canvas.findByText(STAND_UP)).toBeInTheDocument();

    // An area that doesn't exist is a no-op.
    fireEvent.keyDown(document.body, { code: 'Digit9', key: 'ª', altKey: true });
    expect(control).toHaveTextContent('Work');

    fireEvent.keyDown(document.body, { code: 'Digit0', key: 'º', altKey: true });
    await waitFor(() => expect(control).toHaveTextContent('All'));
    expect(await canvas.findByText(GROCERIES)).toBeInTheDocument();
  }
};

export const ShortcutsIgnoredInTextField: Story = {
  decorators: [
    Story => (
      <>
        <input data-testid="scratch-input" aria-label="Scratch" />
        <Story />
      </>
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = await canvas.findByTestId('focus-control');
    const input = canvas.getByTestId('scratch-input');

    input.focus();
    fireEvent.keyDown(input, { code: 'Digit1', key: '¡', altKey: true });
    expect(control).toHaveTextContent('All');

    input.blur();
    fireEvent.keyDown(document.body, { code: 'Digit1', key: '¡', altKey: true });
    await waitFor(() => expect(control).toHaveTextContent('Work'));
  }
};

export const NoAreasNoControl: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText(GROCERIES)).toBeInTheDocument();
    expect(canvas.queryByTestId('focus-control')).not.toBeInTheDocument();

    // ⌥1 does nothing either.
    fireEvent.keyDown(document.body, { code: 'Digit1', key: '¡', altKey: true });
    expect(canvas.getByText(GROCERIES)).toBeInTheDocument();
  }
};

export const FlagOffNoControl: Story = {
  parameters: { flags: { 'area.focus': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText(GROCERIES)).toBeInTheDocument();
    expect(canvas.queryByTestId('focus-control')).not.toBeInTheDocument();

    fireEvent.keyDown(document.body, { code: 'Digit1', key: '¡', altKey: true });
    expect(canvas.getByText(GROCERIES)).toBeInTheDocument();
  }
};

// AE2, §3.3: Focus is restored from this device's storage on mount (a reload), under the user's namespace.
export const RestoredFromDevice: Story = {
  args: {
    deviceState: {
      state: createMemoryDeviceState({
        [focusKey('user-a')]: AREA_PERSONAL_ID,
        [focusKey('user-b')]: AREA_WORK_ID
      }),
      userId: 'user-a'
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByTestId('focus-control')).toHaveTextContent('Personal'));
  }
};

// AE2: a stored focus whose tag no longer exists falls back to All, and 'all' is written back.
const staleState = createMemoryDeviceState({ [focusKey('user-a')]: 'tagdeleted00000' });

export const StoredAreaGoneFallsBackToAll: Story = {
  args: { deviceState: { state: staleState, userId: 'user-a' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByTestId('focus-control')).toHaveTextContent('All');
    await waitFor(async () => expect(await staleState.get(focusKey('user-a'))).toBe('all'));
  }
};

export const ChoiceIsWrittenToDevice: Story = {
  args: { deviceState: { state: createMemoryDeviceState(), userId: 'user-a' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const state = args.deviceState!.state;
    await canvas.findByTestId('focus-control');

    fireEvent.keyDown(document.body, { code: 'Digit1', key: '¡', altKey: true });
    await waitFor(async () => expect(await state.get(focusKey('user-a'))).toBe(AREA_WORK_ID));
  }
};

// MOBILE_SPEC.md §4, §5.7: on compact the control sits at the top of the drawer and its picker is a Sheet
// with no ⌥ hints. The drawer and sheet portal to `document.body`.
export const MobileDrawer: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    (await body.findByRole('button', { name: 'Menu' })).click();
    expect(await body.findByTestId('focus-control')).toHaveTextContent('All');
  }
};

export const MobilePickerSheet: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    (await body.findByRole('button', { name: 'Menu' })).click();
    (await body.findByTestId('focus-control')).click();

    const sheet = await body.findByRole('dialog');
    const listbox = within(sheet).getByRole('listbox', { name: 'Focus' });
    expect(within(listbox).getAllByRole('option')).toHaveLength(3);
  }
};

export const MobileChooseAreaScopesToday: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    expect(await body.findByText(GROCERIES)).toBeInTheDocument();

    (await body.findByRole('button', { name: 'Menu' })).click();
    (await body.findByTestId('focus-control')).click();
    (await body.findByRole('option', { name: /Work/ })).click();

    await waitFor(() => expect(body.queryByText(GROCERIES)).not.toBeInTheDocument());
    expect(await body.findByText(STAND_UP)).toBeInTheDocument();
    expect(body.getByTestId('focus-control')).toHaveTextContent('Work');
  }
};
