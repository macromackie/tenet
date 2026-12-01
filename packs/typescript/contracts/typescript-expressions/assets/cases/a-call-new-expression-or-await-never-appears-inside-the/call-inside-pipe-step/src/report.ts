import { Effect, pipe } from 'effect';

export function readReport(order: { id: string }): Effect.Effect<string> {
  const start = Effect.succeed(order);

  return pipe(start, Effect.map(describe), Effect.tap(Effect.log(order.id)));
}

function describe(order: { id: string }): string {
  return order.id;
}
