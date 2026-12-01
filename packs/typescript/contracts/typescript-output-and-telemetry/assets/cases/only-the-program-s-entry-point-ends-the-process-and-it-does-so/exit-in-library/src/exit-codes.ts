export const EXIT = { failure: 1, ok: 0, usage: 2 } as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];
