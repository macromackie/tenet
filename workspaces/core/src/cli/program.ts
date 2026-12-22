import { Clock, Cause, Effect, Exit, Fiber } from "effect";
import { type Exit as ExitCode, type IO, type Services } from "./definitions.ts";
import { ioError, write } from "./io.ts";
import { reviewOptions } from "./review.ts";
import { parseCommand } from "./parse.ts";
import { failure } from "./failure.ts";
import { discover } from "./progress.ts";
export function main(
  args: readonly string[],
  version: string,
  io: IO,
  services: Services = {},
): Effect.Effect<ExitCode> {
  const json = args.includes("--json");
  return Effect.gen(function* () {
    const action = yield* parseCommand(args);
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
    if (
      action.cmd === "status" &&
      Bun.embeddedFiles.length &&
      process.env.TENET_RELEASE_PROBE === "1"
    ) {
      const { qualifyAnalysis } = yield* Effect.tryPromise({
        try: () => import("./analysis-client.ts"),
        catch: ioError,
      });
      const proof = yield* qualifyAnalysis(io.cwd()).pipe(Effect.mapError(ioError));
      yield* write(io.err, "tenet.analysis " + JSON.stringify(proof) + "\n");
    }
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
export async function analysisProcess(): Promise<ExitCode> {
  const { runAnalysisWorker } = await import("./analysis-worker.ts");
  const result = await Effect.runPromiseExit(runAnalysisWorker());
  if (process.connected) process.disconnect?.();
  return Exit.isSuccess(result) ? 0 : 3;
}
