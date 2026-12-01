import { useOrigin, useStatus } from './hooks.ts';

export function OrderPanel({ ready }: { ready: boolean }): string {
  const view = { open: ready && true, origin: useOrigin(), status: ready ? 'open' : 'closed', tone: useStatus() };

  return `${view.origin} ${view.status} ${view.tone}`;
}
