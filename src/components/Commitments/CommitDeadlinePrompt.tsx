import { startOfDay } from 'date-fns';
import { DeadlineOptions } from '../DeadlineOptions';

// E1 (VIEWS_SPEC.md §2.5): committing an item that has no deadline asks for one first — today or later,
// and no "Remove deadline", since a commitment needs a deadline. Shown in the shared modal
// (`useModal().openModal`); closing it without picking is the "cancel" (nothing has been applied).

export interface CommitDeadlinePromptProps {
  now: Date;
  setDeadline(date: Date): void;
}

export function CommitDeadlinePrompt({ now, setDeadline }: CommitDeadlinePromptProps) {
  return (
    <div data-testid="commit-deadline-prompt">
      <div className="c-options__section">
        <div className="c-commit-prompt__message">
          A commitment needs a deadline. Pick one to commit.
        </div>
      </div>
      <DeadlineOptions
        value={null}
        minDate={startOfDay(now)}
        canRemove={false}
        setDeadline={date => date && setDeadline(date)}
      />
    </div>
  );
}

export default CommitDeadlinePrompt;
