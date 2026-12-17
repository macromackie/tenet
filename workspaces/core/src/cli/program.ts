import { Clock, Cause, Effect, Exit, Fiber } from "effect";
import { type Exit as ExitCode, type IO, type Services } from "./definitions.ts";
import { write, ioError } from "./io.ts";
import { reviewOptions } from "./review.ts";
import { parse } from "./parse.ts";
import { failure } from "./failure.ts";
import { discover } from "./progress.ts";
import { help } from "./help.ts";
export function main(
  args: readonly string[],
  version: string,
  io: IO,
  services: Services = {},
): Effect.Effect<ExitCode> {
  const json = args.includes("--json");
  return Effect.gen(function* () {
    const action = yield* parse(args);
    if (action.cmd === "help" || action.cmd === "version") {
      yield* write(io.out, action.cmd === "help" ? help(action.command) : version + "\n");
      return 0 as const;
    }
    const command =
      action.cmd === "check" || action.cmd === "ask"
        ? {
            ...action,
            options: services.options ?? (yield* reviewOptions({ command: action.cmd })),
          }
        : action;
    const startedMs = yield* Clock.currentTimeMillis;
    const progress =
      action.cmd === "check" ? yield* discover(json ? { ...io, tty: false } : io) : undefined;
    const { dispatch } = yield* Effect.tryPromise({
      try: () => import("./runtime.ts"),
      catch: ioError,
    });
    return yield* dispatch(command, version, io, services, startedMs, progress);
  }).pipe(
    Effect.scoped,
    Effect.catch((e) => failure(io, json, e)),
    Effect.catchDefect(() => failure(io, json, { message: "Unexpected command failure." })),
  );
}
export async function runProcess(
  args: readonly string[],
  version: string,
  io: IO,
): Promise<ExitCode> {
  const root = Effect.runFork(main(args, version, io));
  const interrupt = () => root.interruptUnsafe();
  process.on("SIGINT", interrupt);
  try {
    const exit = await Effect.runPromise(Fiber.await(root));
    if (Exit.isSuccess(exit)) return exit.value;
    return await Effect.runPromise(
      failure(
        io,
        args.includes("--json"),
        { message: "Command failed." },
        Cause.hasInterrupts(exit.cause),
      ),
    );
  } finally {
    process.off("SIGINT", interrupt);
  }
}
