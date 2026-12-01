const HOURS_PER_DAY = 24;

export const LAST_HOUR = HOURS_PER_DAY - 1;

export const readDays = (hours: number): number => hours / HOURS_PER_DAY;
