import dayjs from 'dayjs';

export function dueDate(start: string): string {
  if (start === '') {
    throw new Error('Sorry, we could not read that date. Please try another one.');
  }
  return dayjs(start).add(30, 'day').format('YYYY-MM-DD');
}
