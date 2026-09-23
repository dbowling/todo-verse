import { format, isSameYear } from 'date-fns';

/** `../app/helpers/format-date.js` */
export function formatDate(date: Date): string {
  return format(date, isSameYear(date, new Date()) ? 'MMM dd' : 'MMM dd, yyyy');
}
