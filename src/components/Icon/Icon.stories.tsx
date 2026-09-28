import type { Meta, StoryObj } from '@storybook/react-vite';
import { Icon, type IconName } from './Icon';

const meta: Meta<typeof Icon> = {
  title: 'Components/Icon',
  component: Icon,
  tags: ['autodocs'],
  args: {
    name: 'inbox',
    className: 'c-icon c-icon--inbox c-icon--18'
  }
};

export default meta;

type Story = StoryObj<typeof Icon>;

export const Default: Story = {};

const ICON_NAMES: IconName[] = [
  'anytime',
  'cancel',
  'caution',
  'checkbox-mark',
  'completed-project',
  'delete',
  'delete2',
  'flag',
  'handle',
  'has-notes',
  'has-subtasks',
  'inbox',
  'keyboard',
  'logbook',
  'mark-as-canceled',
  'mark-as-completed',
  'mark-as-uncompleted',
  'more',
  'move',
  'no',
  'note',
  'plus',
  'redo',
  'someday',
  'subtask-checkbox',
  'subtask-delete',
  'tag',
  'today',
  'trash',
  'uncompleted-project',
  'upcoming',
  'view-board',
  'view-list',
  'view-matrix'
];

export const AllIcons: Story = {
  render: () => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))',
        gap: '16px'
      }}
    >
      {ICON_NAMES.map(name => (
        <div
          key={name}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
            padding: '12px',
            border: '1px solid #e5e5e5',
            borderRadius: '6px'
          }}
        >
          <Icon name={name} className="c-icon c-icon--24" style={{ color: '#555' }} />
          <code style={{ fontSize: '11px', textAlign: 'center', wordBreak: 'break-word' }}>
            {name}
          </code>
        </div>
      ))}
    </div>
  )
};
