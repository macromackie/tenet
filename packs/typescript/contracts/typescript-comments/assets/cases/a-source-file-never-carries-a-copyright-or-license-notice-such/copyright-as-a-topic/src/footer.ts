export const COPYRIGHT_TEXT = 'All rights reserved';

export function renderFooter(year: number): string {
  // The footer prints the copyright range, which starts at the first release year.
  return `${year} ${COPYRIGHT_TEXT}`;
}
