import { ConfirmPrompt } from '../ConfirmPrompt';

// EM15 (VIEWS_SPEC.md §2.5): the one question every uncommit asks — the task editor, the project header's
// More menu, the actions bar's More menu and matrix drops that uncommit. "Keep deadline" is the default
// (primary, focused): uncommitting takes the promise back, it does not have to take the date with it.
// Closing the dialog, or Cancel, changes nothing. Shown in the shared modal (`useModal().openModal`), or
// in a popover where a modal is already taken (the task editor opened from the matrix is itself a modal).
//
// `canRemoveDeadline` is false for a matrix drop into an Urgent quadrant: an urgent item needs its
// deadline, so the only choice there is to uncommit and keep it.

export interface UncommitPromptProps {
  /** Display names of the items being uncommitted (an empty name reads as its kind's placeholder). */
  names: string[];
  canRemoveDeadline?: boolean;
  onUncommit(removeDeadline: boolean): void;
  onCancel(): void;
}

export function uncommitMessage(count: number, name: string, canRemoveDeadline: boolean): string {
  if (count === 1) {
    return canRemoveDeadline
      ? `Uncommit '${name}'. Also remove its deadline?`
      : `Uncommit '${name}'? It keeps its deadline.`;
  }
  return canRemoveDeadline
    ? `Uncommit ${count} items. Also remove their deadlines?`
    : `Uncommit ${count} items? They keep their deadlines.`;
}

export function UncommitPrompt({
  names,
  canRemoveDeadline = true,
  onUncommit,
  onCancel
}: UncommitPromptProps) {
  return (
    <div data-testid="uncommit-prompt">
      <ConfirmPrompt
        message={uncommitMessage(names.length, names[0] ?? '', canRemoveDeadline)}
        confirmLabel={canRemoveDeadline ? 'Keep deadline' : 'Uncommit'}
        secondaryLabel={canRemoveDeadline ? 'Remove deadline' : undefined}
        onSecondary={canRemoveDeadline ? () => onUncommit(true) : undefined}
        onConfirm={() => onUncommit(false)}
        onCancel={onCancel}
      />
    </div>
  );
}

export default UncommitPrompt;
