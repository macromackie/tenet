export type Mode = 'read' | 'write';
export type Options = { retries?: number };

export const LABELS: Record<Mode, string> = {
  read: 'Read',
  write: 'Write',
};

export function defaults(): Options {
  const options: Options = {};

  return options;
}
