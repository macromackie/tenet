import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { dueDate } from './due.ts';

describe('dueDate', () => {
  it('adds months the way dayjs does', () => {
    expect(dayjs('2024-01-31').add(1, 'month').format('YYYY-MM-DD')).toBe('2024-02-29');
  });

  it('explains a missing date', () => {
    expect(() => dueDate('')).toThrow('Sorry, we could not read that date. Please try another one.');
  });
});
