import { Cause, Effect, Exit, Fiber } from "effect";
import { help, type Exit as ExitCode, type Services, type IO } from "./definitions.ts";
import { CliUsageError, ioError, ioLayer, write } from "./io.ts";
import { parse } from "./parse.ts";

export function main(
  args: readonly string[],
  version: string,
  io: IO,
  services: Services = {},
): Effect.Effect<ExitCode> {
  return Effect.gen(function* () {
    const action = yield* parse(args);
    if (action.cmd === "help" || action.cmd === "version") {
      yield* write(io.out, action.cmd === "help" ? help(action.command) : version + "\n");
      return 0 as const;
    }
    const { dispatch } = yield* Effect.tryPromise({
      try: () => import("./runtime.ts"),
      catch: ioError,
    });
    return yield* dispatch(action, version, services).pipe(Effect.provide(ioLayer(io)));
  }).pipe(
    Effect.catch((error) => {
      const hint = error instanceof CliUsageError ? " Run tenet --help for usage." : "";
      return write(io.err, `tenet: ${error.message}${hint}\n`).pipe(
        Effect.ignore,
        Effect.as(3 as const),
      );
    }),
  );
}

export async function runProcess(
  args: readonly string[],
  version: string,
  io: IO,
): Promise<ExitCode> {
  const root = Effect.runFork(main(args, version, io));
  const interrupt = () => Effect.runFork(Fiber.interrupt(root));
  process.on("SIGINT", interrupt);
  try {
    const exit = await Effect.runPromise(Fiber.await(root));
    if (Exit.isSuccess(exit)) return exit.value;
    if (Cause.hasInterrupts(exit.cause)) return 130;
    io.err(Cause.pretty(exit.cause) + "\n");
    return 3;
  } finally {
    process.off("SIGINT", interrupt);
  }
}
