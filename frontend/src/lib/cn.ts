import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Composes class names, with later Tailwind utilities winning over earlier
 * conflicting ones — so a caller's `className` can override a component's
 * defaults without specificity games.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
