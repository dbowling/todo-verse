import { areaTags } from '../models/focus';
import { useGuardedKeyboard } from '../hooks/useGuardedKeyboard';
import { useThings } from '../state';
import { isTypingTarget } from '../utils/isTypingTarget';
import { useFocus } from './FocusProvider';

// AF3 (AREAS_AND_OKRS.md §3.3, AO28): ⌥0 is All, ⌥1 to ⌥9 the 1st to 9th area in sidebar order (a no-op when
// there is no such area). Matched on `KeyboardEvent.code` (`Digit0`…`Digit9`) because ⌥+digit types other
// characters in `event.key` on macOS. Only while `area.focus` is on, and never in a text field.

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export function useFocusShortcuts({ enabled = true }: { enabled?: boolean } = {}): void {
  const { data } = useThings();
  const { setFocus } = useFocus();
  const areas = areaTags(data);

  useGuardedKeyboard(
    Object.fromEntries(
      DIGITS.map(digit => [
        `alt+Digit${digit}`,
        {
          flag: 'area.focus' as const,
          handler: (event: KeyboardEvent) => {
            if (isTypingTarget(document.activeElement)) {
              return;
            }
            if (digit === 0) {
              event.preventDefault();
              setFocus('all');
              return;
            }
            const area = areas[digit - 1];
            if (area) {
              event.preventDefault();
              setFocus(area.id);
            }
          }
        }
      ])
    ),
    { enabled: enabled && areas.length > 0 }
  );
}
