export const EVENT = { finished: 'job.finished', started: 'job.started' } as const;

export type EventName = (typeof EVENT)[keyof typeof EVENT];
