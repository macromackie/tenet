/** Routing the events keepers emit into the work that started them, so they come out in that work's order. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Emit, Event } from '../../protocol/index.mts';
import type { Capture, Captured, CaptureInput } from './types.mts';

/** The routed emit the keepers are given, and the capture the pipelines hold their events with. */
type OpenedEventRoute = { readonly capture: Capture; readonly emit: Emit };

/** Input of `openEventRoute`. `emit` sends an event to the CLI. */
type OpenEventRouteInput = { readonly emit: Emit };

/**
 * Opens a route. An event emitted inside `capture`, however deep, is held for that capture and returned with its
 * value. The innermost capture holds it. Outside every capture an event goes straight to `emit`.
 */
export function openEventRoute({ emit }: OpenEventRouteInput): OpenedEventRoute {
  const holders = new AsyncLocalStorage<(event: Event) => void>();

  function emitRouted(event: Event): void {
    const hold = holders.getStore() ?? emit;

    hold(event);
  }

  async function capture<Value>({ run }: CaptureInput<Value>): Promise<Captured<Value>> {
    const events: Event[] = [];

    const value = await holders.run((event: Event) => {
      events.push(event);
    }, run);

    return { events, value };
  }

  return { capture, emit: emitRouted };
}
