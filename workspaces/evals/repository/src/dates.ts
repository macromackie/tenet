/** A calendar day at the library, written "2025-03-09". Moments in time are `Date`. */
export type Day = string;

const LIBRARY_TIME_ZONE = "America/Halifax";
const MILLISECONDS_IN_A_DAY = 86_400_000;

/** The day it is at the library. A server in another time zone may already be on the next one. */
export function today(): Day {
  return new Intl.DateTimeFormat("en-CA", { timeZone: LIBRARY_TIME_ZONE }).format(new Date());
}

export function addDays(day: Day, count: number): Day {
  return new Date(Date.parse(day) + count * MILLISECONDS_IN_A_DAY).toISOString().slice(0, 10);
}

/** Whole days from one day to another. Negative when `to` comes first. */
export function daysBetween(from: Day, to: Day): number {
  return (Date.parse(to) - Date.parse(from)) / MILLISECONDS_IN_A_DAY;
}

/** A day as people read it: "Sunday, March 9". */
export function formatDay(day: Day): string {
  return new Intl.DateTimeFormat("en-CA", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(Date.parse(day));
}
