import clsx from 'clsx';
import type { HTMLAttributes } from 'react';

// Ported from `../app/components/progress-pie.js` / `../app/templates/components/progress-pie.hbs`.

const CIRCUMFERENCE = 25.1327412287;

export interface ProgressPieProps extends Omit<HTMLAttributes<HTMLDivElement>, 'className'> {
  /** Percentage (0-100) filled. */
  progress?: number;
  isDashedBorder?: boolean;
  className?: string;
}

export function ProgressPie({
  progress = 0,
  isDashedBorder = false,
  className,
  ...divProps
}: ProgressPieProps) {
  const isZero = progress === 0;
  const strokeDasharray = (progress * CIRCUMFERENCE) / 100;

  return (
    <div className={className} {...divProps}>
      <svg className={clsx('c-progress-pie', isZero && 'is-zero')} viewBox="0 0 24 24">
        <circle
          className="c-progress-pie__circle"
          r="4"
          cx="12"
          cy="12"
          strokeWidth="8"
          strokeDasharray={`${strokeDasharray} ${CIRCUMFERENCE}`}
          stroke="currentColor"
          fill="none"
        />

        <circle
          className="c-progress-pie__border"
          r="11"
          cx="12"
          cy="12"
          strokeWidth="2"
          stroke="currentColor"
          fill="none"
          strokeDasharray={isDashedBorder ? '4' : '0'}
        />
      </svg>
    </div>
  );
}

export default ProgressPie;
