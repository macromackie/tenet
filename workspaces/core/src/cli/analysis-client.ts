import { resolve } from "node:path";
import { Cause, Clock, Context, Effect, Fiber, Layer, Option, Queue, Scope } from "effect";
import {
  AnalysisEngine,
  StandardEvidence,
  type StandardSummary,
  type AnalysisEngineShape,
} from "../check/index.ts";
import { openProject, plan, semanticStandard, type Project } from "../contracts/index.ts";
import {
  DerivedSummaryStore,
  type DerivedSummaryStoreShape,
  type Digest,
} from "../snapshot/index.ts";
import {
  defaults,
  standards,
  EmbeddedExecution,
  ProbeDeadline,
  ProbeLive,
  ProbeService,
  type ToolReadError,
} from "../tools/index.ts";
import { SandboxLive } from "../sandbox/index.ts";
import type { Services } from "./definitions.ts";
import {
  acceptReceipt,
  frame,
  frozen,
  unavailable,
  type Frame,
  type Job,
  type Init,
} from "./analysis-protocol.ts";

function command() {
  if (Bun.embeddedFiles.length) return [process.execPath];
  return [
    process.execPath,
    "--no-env-file",
    "--no-install",
    resolve(import.meta.dir, "../main.ts"),
  ];
}

type Inbox = Queue.Queue<Frame, ToolReadError>;
type Ingest = DerivedSummaryStoreShape["ingest"];

function channels() {
  const pending = new Map<number, Inbox>();
  let closed = false;
  function close() {
    closed = true;
    for (const queue of pending.values()) Queue.failCauseUnsafe(queue, Cause.fail(unavailable()));
    pending.clear();
  }
  function receive(raw: unknown) {
    const message = frame(raw);
    if (Option.isNone(message)) return close();
    const queue = pending.get(message.value.id);
    if (queue) Queue.offerUnsafe(queue, message.value);
  }
  return { pending, close, receive, closed: () => closed };
}

function spawn(link: ReturnType<typeof channels>) {
  const { PATH, HOME, TMPDIR } = process.env;
  return Bun.spawn(command(), {
    // A source checkout under review may supply Bun preloads through bunfig.toml.
    cwd: "/",
    env: { PATH, HOME, TMPDIR, TENET_ANALYSIS_WORKER: "1" },
    ipc: link.receive,
    onDisconnect: link.close,
    onExit: link.close,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
  });
}
type Child = ReturnType<typeof spawn>;

const stop = Effect.fnUntraced(function* (proc: Child) {
  const attempt = (f: () => void) => Effect.try(f).pipe(Effect.ignore);
  yield* attempt(() => proc.send({ type: "shutdown" }));
  yield* attempt(() => proc.disconnect());
  const exited = Effect.tryPromise(() => proc.exited).pipe(Effect.ignore);
  const wait = exited.pipe(Effect.interruptible, Effect.timeoutOption(100));
  if (Option.isSome(yield* wait)) return;
  yield* attempt(() => proc.kill("SIGTERM"));
  if (Option.isSome(yield* wait)) return;
  yield* attempt(() => proc.kill("SIGKILL"));
  yield* exited;
});

type ResponseRequest = { inbox: Inbox; ingest: Ingest };
const response = Effect.fnUntraced(function* ({ inbox, ingest }: ResponseRequest) {
  let count = 0;
  while (true) {
    const message = yield* Queue.take(inbox);
    if (message.type === "failure") return yield* unavailable();
    if (message.type !== "summaries") {
      if (count !== message.summaryCount) return yield* unavailable();
      return message;
    }
    count += message.entries.length;
    if (ingest) {
      for (const { key, data } of message.entries) yield* ingest(key, data).pipe(Effect.ignore);
    }
  }
});

type Channel = { proc: Child; link: ReturnType<typeof channels>; ingest: Ingest };
function exchange({ proc, link, ingest }: Channel) {
  let sequence = 0;
  return Effect.fn("tenet.analysis.request")(function* (job: Job) {
    const id = ++sequence;
    const queue = yield* Queue.unbounded<Frame, ToolReadError>();
    if (link.closed()) return yield* unavailable();
    link.pending.set(id, queue);
    const send = Effect.try({ try: () => proc.send({ id, job }), catch: unavailable });
    const cancel = Effect.try(() => proc.send({ type: "cancel", id })).pipe(Effect.ignore);
    return yield* send.pipe(
      Effect.andThen(response({ inbox: queue, ingest })),
      Effect.onInterrupt(() => cancel),
      Effect.ensuring(Effect.sync(() => link.pending.delete(id))),
    );
  });
}

type ConnectRequest = { init: Init; ingest?: Ingest };
export const connect = Effect.fn("tenet.analysis.connect")(function* ({
  init,
  ingest,
}: ConnectRequest) {
  const link = channels();
  const proc = yield* Effect.acquireRelease(
    Effect.try({ try: () => spawn(link), catch: unavailable }),
    stop,
  );
  const drain = Effect.tryPromise(() => proc.stderr.pipeTo(new WritableStream())).pipe(
    Effect.ignore,
  );
  yield* Effect.forkScoped(drain);
  const request = exchange({ proc, link, ingest });
  const rpc = Effect.fnUntraced(function* (job: Job) {
    const remaining = init.deadlineMs - (yield* Clock.currentTimeMillis);
    if (remaining <= 0) return yield* unavailable();
    return yield* request(job).pipe(
      Effect.timeoutOrElse({
        duration: remaining,
        orElse: () => Effect.fail(unavailable()),
      }),
    );
  });
  const ready = yield* rpc(init);
  if (ready.type !== "ready" || ready.pid !== proc.pid) return yield* unavailable();
  return { rpc, pid: ready.pid };
});

type Connection = Effect.Success<ReturnType<typeof connect>>;
type StandardsRequest = { child: Connection; plan: Init["plan"] };

const readStandards = Effect.fnUntraced(function* ({ child, plan }: StandardsRequest) {
  const response = yield* child.rpc({ type: "standardEvidence" });
  if (response.type !== "standardEvidence" || response.plan !== plan.id)
    return yield* unavailable();
  const records = new Map<Digest, StandardSummary>();
  for (const { claim, summary } of response.entries) {
    if (records.has(claim)) return yield* unavailable();
    Object.freeze(summary.adoption);
    Object.freeze(summary.deleted);
    records.set(claim, Object.freeze(summary));
  }
  return records;
});

type SessionRequest = Pick<Init, "root" | "plan" | "fresh" | "limits"> & { project: Project };
const session = Effect.fnUntraced(function* ({
  root,
  project,
  plan,
  fresh,
  limits,
}: SessionRequest) {
  const summaries = yield* Effect.serviceOption(DerivedSummaryStore);
  const ingest = Option.getOrUndefined(summaries)?.ingest;
  const scope = yield* Effect.scope;
  const deadline = yield* ProbeDeadline;
  const deadlineMs = Number.isFinite(deadline)
    ? deadline
    : (yield* Clock.currentTimeMillis) + limits.ms;

  // The first reader starts the fiber. Cancelling that reader leaves it alive for other probes.
  const shared = Effect.fnUntraced(function* <A, E>(task: Effect.Effect<A, E>) {
    const start = yield* Effect.cached(Effect.forkIn(task, scope));
    return Effect.flatMap(start, Fiber.join);
  });
  const start = Effect.suspend(() =>
    connect({
      init: { type: "init", root, ...frozen(project), plan, fresh, limits, deadlineMs },
      ingest,
    }),
  ).pipe(Effect.provideService(Scope.Scope, scope));
  const child = yield* shared(start);
  const evidence = yield* shared(
    child.pipe(
      Effect.flatMap((connection) => readStandards({ child: connection, plan })),
      Effect.option,
    ),
  );
  return { child, evidence, fresh };
});

type Session = Effect.Success<ReturnType<typeof session>>;
function warming(sessions: WeakMap<Project, Session>): AnalysisEngineShape {
  function warm({ project, job }: { project: Project; job: Job }) {
    const current = sessions.get(project);
    if (!current || current.fresh) return Effect.void;
    return current.child.pipe(
      Effect.flatMap(({ rpc }) => rpc(job)),
      Effect.ignore,
    );
  }
  return {
    prewarmClaims: ({ project, plan, openClaims }) => {
      const relations = warm({ project, job: { type: "prewarmClaims", openClaims } });
      const current = sessions.get(project);
      if (!current || !plan.claims.some((c) => semanticStandard(c) && openClaims.includes(c.id)))
        return relations;
      return Effect.all([current.evidence, relations], { concurrency: 2, discard: true });
    },
    warmStatus: ({ project, fresh }) => warm({ project, job: { type: "warmStatus", fresh } }),
  };
}

function services({ root, live }: { root: string; live: ProbeService["Service"] }) {
  const sessions = new WeakMap<Project, Session>();
  const open = ProbeService.openWith(
    Effect.fnUntraced(function* (request) {
      const { project, plan, store, fresh, limits } = request;
      const current = yield* session({ root, project, plan, fresh, limits });
      sessions.set(project, current);
      const run: NonNullable<typeof EmbeddedExecution.Service.run> = Effect.fnUntraced(
        function* (header, prior) {
          const response = yield* current.child.pipe(
            Effect.flatMap(({ rpc }) => rpc({ type: "runProbe", target: header.key, prior })),
            Effect.orElseSucceed(() => null),
          );
          if (response?.type !== "probeResult") return null;
          return yield* acceptReceipt(store, header, response.receiptBytes);
        },
      );
      return yield* live
        .open(project, plan, store, fresh, limits)
        .pipe(Effect.provideService(EmbeddedExecution, { run }));
    }),
  );
  const get = Effect.fnUntraced(function* (project: Project, claim: Digest) {
    const current = sessions.get(project);
    if (!current) return;
    return Option.getOrUndefined(yield* current.evidence)?.get(claim);
  });
  return Context.make(ProbeService, { ...live, open }).pipe(
    Context.add(AnalysisEngine, warming(sessions)),
    Context.add(StandardEvidence, { get }),
  );
}

export function isolatedAnalysisLayer(root: string, options: Services) {
  const live = ProbeLive.pipe(Layer.provide(options.sandbox ?? SandboxLive));
  return Layer.effectContext(
    Effect.map(ProbeService, (service) => services({ root, live: service })),
  ).pipe(Layer.provide(live));
}

export const qualifyAnalysis = Effect.fnUntraced(function* (root: string) {
  const project = yield* openProject({ root, base: null }, standards);
  const child = yield* connect({
    init: {
      type: "init",
      root,
      ...frozen(project),
      plan: yield* plan(project, "changed"),
      fresh: false,
      limits: defaults,
      deadlineMs: (yield* Clock.currentTimeMillis) + 15000,
    },
  });
  return yield* child.rpc({ type: "warmStatus", fresh: false });
}, Effect.scoped);
