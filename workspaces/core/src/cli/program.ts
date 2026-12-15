import { help } from "./help.ts";
import { Cause, Effect, Exit, Fiber } from "effect";
import { type Exit as ExitCode, type Services, type IO } from "./definitions.ts";
import { ioError, ioLayer, write } from "./io.ts";
import { failure, wantsJson } from "./failure.ts";
import { parse } from "./parse.ts";

export function main(
  args: readonly string[],
  version: string,
  io: IO,
  services: Services = {},
): Effect.Effect<ExitCode> {
  const json = wantsJson(args);
  return Effect.gen(function* () {
    const action = yield* parse(args, io.cwd);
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
    Effect.catch((error) => failure(io, json, error)),
    Effect.catchDefect((error) => failure(io, json, ioError(error))),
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
