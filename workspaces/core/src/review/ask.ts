import { origins } from "./prior.ts";
import { Clock, Effect, Option } from "effect";
import { withAbortSignal } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai";
import {
  AssistantEntry,
  ROOT_CONVERSATION_ID,
  UsageDoc,
  createRegistry,
  type Harness,
  type Conversation,
} from "@earendil-works/pi-durable";
import {
  decode,
  problem,
  emptySpend,
  AskReport,
  type HistoryReader,
  type HistoryCitation,
  type Archive,
} from "../check/index.ts";
import { verifiedRecord, type RecordContext } from "./record.ts";
import { resolveCitations } from "./answer.ts";
import { ReviewOptions, ReviewProviderService, type ReviewProvider } from "./provider.ts";
import { document } from "./document.ts";
import { Budget } from "./budget.ts";
import { ctx, inspect, scopedHarness, settings } from "./harness.ts";
import { historyTools, load, type History } from "./history.ts";
import { entries, roundEnd } from "./archive.ts";
import { answerAgent } from "./prompt.ts";
import { durable, redact } from "./errors.ts";
import { catalog, prepare } from "./models.ts";

const boundary = Effect.fnUntraced(function* (h: Harness, archive: Archive) {
  const { tasks, submissions } = yield* durable(() => h.inspect(ctx));
  if (tasks.length + submissions.length) return null;
  const doc = yield* durable(() => h.snapshot(document, ctx));
  const find = (id: string) =>
    durable(() => h.commit((tx) => tx.submissionByRequest(ROOT_CONVERSATION_ID, id), ctx));
  const root = yield* find("tenet-root");
  if (!doc || !root || root.id !== doc.root) return null;
  const sub = doc.reminder ? yield* find("tenet-root-reminder") : root;
  if (sub?.type !== "input" || sub.status !== "done" || sub.answer !== doc.answer) return null;
  return yield* lastEntry(h, archive, sub.answer);
});
const lastEntry = Effect.fnUntraced(function* (h: Harness, archive: Archive, id: number) {
  const all = (yield* entries(h)).filter((e) => e.conversationId === ROOT_CONVERSATION_ID);
  const answer = all.find((e) => e.id === id);
  const last = answer ? roundEnd(all, answer) : null;
  if (
    !answer ||
    !AssistantEntry.is(answer) ||
    !last ||
    last.id < answer.id ||
    !archive.links.some((l) => l.conversation === ROOT_CONVERSATION_ID && l.entry === last.id)
  )
    return null;
  return last.id;
});
const follow = Effect.fnUntraced(function* (fork: Conversation, record: string, question: string) {
  yield* durable(() => fork.reset(record, ctx));
  const sub = yield* durable(() => fork.submit({ type: "input", content: redact(question) }, ctx));
  const settled = yield* durable((signal) => sub.wait(withAbortSignal(signal, ctx)));
  if (settled.type !== "input" || settled.status !== "done") return null;
  const entry = yield* durable(() =>
    fork.commit((tx) => tx.entry(AssistantEntry, settled.answer), ctx),
  );
  const msg = entry?.model?.[0];
  if (msg?.role !== "assistant") return null;
  return msg.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
});
type Question = {
  options: ReviewOptions;
  provider: ReviewProvider;
  question: string;
  source: RecordContext;
  dir: string | null;
};
const answer = Effect.fn("tenet.review.answer")(function* (q: Question, ledger: Harness) {
  const { options, dir, question, source } = q;
  const tools = historyTools(source.histories, source.focus?.id ?? null);
  const { registry, agent } = answerAgent(options.coordinator, tools.list);
  const models = catalog(true);
  const deadline = (yield* Clock.currentTimeMillis) + options.limits.maxWallMs;
  const budget = new Budget(options.limits, deadline, ledger);
  yield* budget.restore();
  yield* prepare(models, options, q.provider, budget, true);
  return yield* scopedHarness(dir, { models: models.models, settings, registry }, (h) =>
    Effect.gen(function* () {
      const { first } = source;
      const at = dir ? yield* boundary(h, first.archive) : null;
      if (dir && !at) return yield* problem("Unsafe answer fork");
      const original = yield* durable(() => h.conversation(ROOT_CONVERSATION_ID, ctx));
      const fork =
        at && original
          ? yield* durable(() =>
              original.fork(at, { ownership: { kind: "ownerless" }, agent }, ctx),
            )
          : yield* durable(() => h.root(ctx, { agent }));
      const remaining = Math.max(0, deadline - Date.now());
      const response = yield* follow(fork, source.prompt, question).pipe(
        Effect.timeoutOption(remaining),
        Effect.ensuring(
          durable(() => fork.abort(ctx, { background: true })).pipe(
            Effect.andThen(durable(() => h.waitForIdle(ctx))),
            Effect.ensuring(Effect.suspend(() => budget.drain())),
            Effect.orDie,
          ),
        ),
      );
      const usage = yield* durable(() => h.snapshot(UsageDoc, fork.id, ctx));
      const spend = yield* budget.spend(usage);
      const result = resolveCitations(Option.getOrNull(response), source, tools.viewed);
      return { spend, result };
    }),
  );
});
const modelAnswer = Effect.fnUntraced(function* (
  store: HistoryReader,
  h: History,
  question: Omit<Question, "dir">,
) {
  const source = h.archive;
  const safe = source.pi ? yield* inspect(source.pi, (h) => boundary(h, source)) : null;
  const dir = safe ? yield* store.copy(source) : null;
  const opts = { models: createModels(), registry: createRegistry() };
  return yield* scopedHarness(null, opts, (ledger) => answer({ ...question, dir }, ledger));
});
function auditResults(target: string, { report, legacy }: Archive) {
  if (target === report.run && legacy)
    return {
      rubric: legacy.results.map(({ criterion, subject, value, reason }) => ({
        criterion,
        subject,
        value,
        reason,
      })),
    };
  if (target !== report.run || !report.maintenance) return {};
  return { rubric: report.maintenance.results };
}
export const ask = Effect.fn("tenet.review.ask")(function* (
  store: HistoryReader,
  target: string,
  question: string | null,
  options: ReviewOptions,
) {
  const provider = yield* ReviewProviderService;
  const { run, finding, claims } = yield* store.resolve(target);
  const first = yield* load(yield* store.read(run));
  if (first.doc.run !== run) return yield* problem("Wrong history run");
  const { histories, missing } = yield* origins(store, first, claims);
  const { report } = first.archive;
  const source = verifiedRecord(first, histories, claims, finding);
  const { record, links } = source;
  const query =
    question && options.trust === first.archive.seal.trust
      ? yield* modelAnswer(store, first, {
          question,
          options,
          provider,
          source,
        }).pipe(
          Effect.scoped,
          Effect.catch((e) => (e.code === "provider" ? Effect.succeed(null) : Effect.fail(e))),
        )
      : null;
  if (question && !query?.result)
    missing.push(
      query ? "No supported answer with verified citations" : "Review access unavailable",
    );
  return yield* decode(AskReport, {
    schema: "tenet.ask/2",
    ...auditResults(target, first.archive),
    run,
    target,
    question: question && redact(question),
    record,
    missing,
    verdict: report.exit,
    snapshot: report.head,
    ...response(query, links),
    exit: missing.length ? 2 : 0,
  });
});

function response(
  query: Effect.Success<ReturnType<typeof modelAnswer>> | null,
  links: HistoryCitation[],
) {
  return {
    answer: query?.result?.answer ?? null,
    citations: query?.result?.citations ?? links,
    spend: query?.spend ?? emptySpend,
    usedModel: !!query?.spend.requests,
  };
}
