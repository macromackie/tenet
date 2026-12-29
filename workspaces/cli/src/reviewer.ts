// Runs one reviewer to a typed answer. This is the only module that knows about Pi.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type {
  Api,
  AssistantMessage,
  AssistantMessageEvent,
  Message,
  Model,
  SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { lazyStream } from "@earendil-works/pi-ai/api/lazy";
import { createModels, type Provider } from "@earendil-works/pi-ai/models";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import {
  type ConversationId,
  createRegistry,
  defineDoc,
  defineExtension,
  defineTool,
  Harness,
  LiveDoc,
  ProviderDoc,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { arr, bool, int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-schema";
import { CannotRun, type Snapshot } from "./git.ts";
import { digest, type Lookup, look, type Section } from "./question.ts";
import type { About, Agent, Trace } from "./trace.ts";

export type { Provider };

/**
 * The model for each job, chosen for speed first and then for what it misses. On a small change Haiku is twice as fast as
 * the others. On a large one it is no faster and misses more, so Ember takes those. The checker comes from another
 * family, so the two fail in different ways. See workspaces/evals/README.md.
 */
export const MODELS = {
  review: { provider: "openrouter", modelId: "anthropic/claude-haiku-5.5", thinkingLevel: "low" },
  reviewLarge: { provider: "openrouter", modelId: "meta/muse-ember-1.1", thinkingLevel: "low" },
  check: { provider: "openrouter", modelId: "openai/gpt-6.2-sol", thinkingLevel: "low" },
  coordinate: { provider: "openrouter", modelId: "openai/gpt-6.2-sol", thinkingLevel: "low" },
} as const satisfies ModelChoice;

/** Where a model answers fastest, at the same price. Google starts to answer in half the time that Meta needs. */
const HOSTS: Record<string, string> = { "meta/muse-ember-1.1": "google-vertex/global" };

type Job = "review" | "reviewLarge" | "check" | "coordinate";
type Thinking = "low" | "medium" | "high" | "xhigh";
export type ModelChoice = Record<Job, { provider: string; modelId: string; thinkingLevel: Thinking }>;

const LIMITS = {
  atOnce: 48,
  warmupMs: 2_000,
  slowMs: 4_000,
  silentMs: 20_000,
  answerTokens: 32_000,
  corrections: 2,
};
/** How often each role can look things up. A run waits for every round, so only the one who hears the author gets more than one. */
const ROUNDS: Record<Role, number> = {
  review: 1,
  check: 1,
  hear: 3,
  arrange: 0,
  compare: 0,
  examples: 0,
};
/** From this many characters a change is a large one: another model reviews it, and it pays to wait until it is cached. */
const LARGE = 150_000;

const Quote = obj({
  path: str({ description: "Path of the file" }),
  quote: str({ description: "One to three whole lines, copied exactly, without the leading + or -" }),
});

/** The shape of each role's answer, as a JSON schema. */
export const ANSWERS = {
  review: obj({
    problems: arr(
      obj({
        path: str({ description: "The changed file that causes the problem" }),
        quote: str({
          description: "The line showing the failure in the assigned file, copied without the diff marker",
        }),
        problem: str({ description: "What is wrong and what it leads to, in one to three plain sentences" }),
        evidence: opt(Quote),
        doneWhen: str({ description: "What will be true once it is fixed, in one sentence" }),
        earlier: opt(
          int({ description: "Number of the earlier finding for this same operation and obligation" }),
        ),
        why: opt(
          str({
            description: "For a continuing or late problem, what still fails, changed or was missed earlier",
          }),
        ),
      }),
      { description: "Empty when the change keeps the contract" },
    ),
    earlier: opt(
      arr(
        obj({
          number: int(),
          decision: oneOf(["fixed", "accepted"], {
            description:
              "Use fixed if the original problem is gone or was mistaken. Use accepted if the existing exception still applies.",
          }),
          why: str({ description: "Show which current facts settle the problem or preserve the exception." }),
        }),
        {
          description:
            "Open or accepted findings resolved or still excused. Put continuing breaches in problems instead.",
        },
      ),
    ),
  }),
  check: obj({
    findings: arr(
      obj({
        number: int(),
        title: opt(str({ description: "Short title naming only the fault that stands" })),
        goesWrong: opt(
          str({
            description:
              "Give the current cause and consequence. For a reply, supply this and doneWhen only when narrowing the finding.",
          }),
        ),
        evidence: opt(Quote),
        doneWhen: opt(
          str({
            description:
              "For each new or revised finding that stands, the checked outcome that resolves it in one sentence",
          }),
        ),
        stands: bool(),
        different: opt(
          bool({ description: "The proposed link concerns a different operation or obligation" }),
        ),
        resolved: opt(
          str({ description: "Current evidence that separately settles the earlier open finding" }),
        ),
        why: str({ description: "The fact that decides it, in one or two sentences" }),
        checked: opt(bool({ description: "Whether the code let you confirm the author's reason" })),
        contradiction: opt(Quote),
        exception: opt(
          str({
            description: "A line for the contract's Exceptions section, if the reason is a general one",
          }),
        ),
      }),
    ),
  }),
  arrange: obj({
    groups: arr(
      obj({
        title: opt(str({ description: "Short title naming the shared problem" })),
        numbers: arr(int(), { description: "The findings to settle together" }),
        problem: str({ description: "What is wrong and what it leads to, in one to three plain sentences" }),
        doneWhen: str({ description: "What will be true once all of them are settled, in one sentence" }),
      }),
    ),
    worst: opt(arr(int(), { description: "Up to five findings that would do real harm, the worst first" })),
  }),
  hear: obj({
    reasons: arr(obj({ number: int(), reason: str() })),
    answer: str({
      description: "Your reply to everything that is not a reason. Empty when there is nothing else",
    }),
  }),
  compare: obj({
    clashes: arr(
      obj({
        contracts: arr(str()),
        problem: str({ description: "What cannot be kept, or what is said twice, and what to change" }),
      }),
    ),
  }),
  examples: obj({
    examples: arr(
      obj({
        number: int(),
        breaks: bool({ description: "Whether it breaks the rule" }),
        why: str({ description: "The words of the rule that decide it, in one sentence" }),
      }),
    ),
  }),
};

export type Role = keyof typeof ANSWERS;
export type Answers = { [R in Role]: Static<(typeof ANSWERS)[R]> };
type Correction<R extends Role> = { retry: string; unfinished: string; keep?: Answers[R] };

type Question<R extends Role> = {
  role: R;
  instructions: string;
  /** The part that many reviewers share, such as the change. */
  sections?: Section[];
  question: string;
  about?: About;
  /** A correction can keep valid parts and ask just for the rest. */
  check?: (
    answer: Answers[R],
    corrected: boolean,
    kept?: Answers[R],
  ) => string | undefined | Correction<R> | { answer: Answers[R] };
};
/** There is no answer, and this is why. */
export type Unfinished = { unfinished: string };
type Reply<R extends Role> = { answer: Answers[R] } | Unfinished;

export type Reviewers = {
  ask: <R extends Role>(question: Question<R>) => Promise<Reply<R>>;
  /** Dollars spent by this invocation, including duplicate requests. */
  cost: () => Promise<number>;
  close: () => Promise<void>;
};

// Pi reports HTTP failures as either an exception or a message at the end of a stream.
export function providerStatus(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
  const code = typeof status === "number" ? status : Number(message.match(/^(?:HTTP\s+)?([45]\d\d)\b/i)?.[1]);
  let action;
  if (code === 401) action = "Check your OPENROUTER_API_KEY before retrying.";
  if (code === 402) action = "Check your OpenRouter credits before retrying.";
  if (code === 403)
    action = /budget limit exceeded/i.test(message)
      ? "OpenRouter budget limit exceeded. Ask for a higher limit or retry after it resets."
      : "OpenRouter denied access. Check the key’s budget and model permissions before retrying.";
  return { code, denied: action ? new CannotRun(`HTTP ${code}. ${action}`) : undefined };
}

/** Even a fully cached review requires a working OpenRouter key. This request sends no code. */
export async function requireAccess() {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key?.trim())
    throw new CannotRun("Set OPENROUTER_API_KEY to your key from https://openrouter.ai and try again.");
  const response = await fetch("https://openrouter.ai/api/v1/key", {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  }).catch(() => undefined);
  const { denied } = providerStatus(response);
  if (denied) throw denied;
  const body = response?.ok && (await response.json().catch(() => null));
  if (!body || typeof body !== "object" || !("data" in body) || !body.data)
    throw new CannotRun("Could not verify access to OpenRouter. Check your connection and try again.");
}

type Notes = {
  answer: Answers[Role] | null;
  corrections?: number;
  kept?: Answers[Role];
  unfinished?: string;
};
const NotesDoc = defineDoc<Notes>({
  kind: "tenet.notes",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  initial: () => ({ answer: null }),
  checkpointWhen: () => true,
});
const KnownDoc = defineDoc<Record<string, ConversationId>>({
  kind: "tenet.reviewers",
  version: 1,
  scope: "session",
  initial: () => ({}),
  checkpointWhen: () => true,
});

const verdict = <R extends Role>(role: R) =>
  defineTool({
    name: "verdict",
    description: "Give your answer. Call it once, when you are sure.",
    parameters: ANSWERS[role],
    replay: "safe",
    async execute(answer, api, signal) {
      await api.commit(async (tx) => {
        (await tx.doc(NotesDoc, api.conversationId)).answer = answer;
      }, signal);
      return { output: [{ type: "text", text: "Recorded." }], control: { terminate: true } };
    },
  });

/** The tools for looking things up. */
function lookups(snapshot: Snapshot) {
  const tool = <P extends Parameters<typeof obj>[0]>(
    name: Lookup["tool"],
    description: string,
    parameters: P,
  ) =>
    defineTool({
      name,
      description,
      parameters: obj(parameters),
      replay: "safe",
      async execute(args) {
        const text = await look(snapshot, { tool: name, args: args as Lookup["args"] });
        return { output: [{ type: "text", text }] };
      },
    });
  return [
    tool(
      "search",
      "Search the code after the change. Lines marked with : match. Lines marked with = give context.",
      {
        pattern: str({
          description:
            "Prefer plain names or POSIX extended expressions. Shorthand like \\b, \\s, \\w or \\d switches to Git's optional Perl-compatible syntax.",
        }),
        within: opt(str({ description: "Only search paths matching this pattern, for example src/**/*.ts" })),
      },
    ),
    tool("read", "Read a file as it is after the change, with line numbers.", {
      path: str(),
      from: opt(int({ description: "First line to read", minimum: 1 })),
    }),
  ];
}

/** Reviewers that work through OpenRouter and keep their conversations in `file` until `close`. */
export async function openReviewers(
  file: string,
  snapshot: Snapshot,
  {
    provider = openrouterProvider(),
    models: choice = MODELS,
    trace,
  }: { provider?: Provider | undefined; models?: ModelChoice; trace?: Trace } = {},
): Promise<Reviewers> {
  const tools = lookups(snapshot);
  const extension = (role: Role) =>
    defineExtension({
      name: `tenet-${role}`,
      tools: ROUNDS[role] > 0 ? [...tools, verdict(role)] : [verdict(role)],
    });
  const extensions = new Map((Object.keys(ANSWERS) as Role[]).map((role) => [role, extension(role)]));
  const registry = createRegistry();
  for (const one of extensions.values()) registry.install(one);
  const models = createModels();
  const sessions = new Map<string, Session>();
  const agents = new Map<string, Agent>();
  const watched = { sessions, agents, trace, spent: 0 };
  models.setProvider(inTurn(provider, watched));
  const harness = await Harness.open(
    await openNodeSqliteStorage(file),
    {
      models,
      registry,
      identity: { client: "tenet" },
      settings: {
        extensions: [],
        retry: { maxRetries: 2, baseDelayMs: 500 },
        stream: { cacheRetention: "short", maxRetries: 0 },
      },
    },
    context,
  );

  /** Starts a reviewer, or finds the one that a run which was cut short left with the same question. */
  async function open<R extends Role>({ role, instructions, sections = [], question, about }: Question<R>) {
    // The change goes in the instructions, which providers cache, so that every contract's reviewer can share it.
    const shared = [instructions, ...sections.map(({ title, text }) => `## ${title}\n\n${text}`)].join(
      "\n\n",
    );
    const session = `tenet-${digest(role, shared)}`;
    sessions.set(session, { role, size: shared.length });
    const id = digest(session, question);
    const { provider: name, modelId, thinkingLevel } = choice[jobOf(role, shared.length)];
    const agent = trace?.agent({
      role,
      model: modelId,
      effort: thinkingLevel,
      ...about,
      promptChars: { shared: shared.length, question: question.length },
    });
    if (agent) agents.set(session + question, agent);
    const known = (await harness.snapshot(KnownDoc, context))?.[id];
    if (known) return { id, agent, conversation: (await harness.conversation(known, context))! };
    const conversation = await harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: {
          model: { provider: name, modelId },
          thinkingLevel,
          extensions: [extensions.get(role)!],
          instructions: shared,
          maxTurns: ROUNDS[role] + 1,
        },
        init: async (tx, created) => {
          (await tx.doc(KnownDoc))[id] = created;
          // OpenRouter sends requests with the same session to the same provider, where the shared text is cached.
          (await tx.doc(ProviderDoc, created)).sessionId = session;
        },
      },
      context,
    );
    return { id, agent, conversation };
  }

  /** Only an interrupted question can resume. Completed reviews belong to branch memory. */
  async function ask<R extends Role>(question: Question<R>): Promise<Reply<R>> {
    const { id, agent, conversation } = await open(question);
    async function finish(reply: Reply<R>) {
      if (agent) Object.assign(agent, reply);
      await harness.commit(async (tx) => {
        delete (await tx.doc(KnownDoc))[id];
      }, context);
      return reply;
    }

    // The same requestId joins the submission an interrupted run made, so nothing is asked twice.
    await conversation.submit({ type: "input", content: question.question, requestId: "question" }, context);
    for (;;) {
      await conversation.waitForIdle(context);
      const notes = await harness.snapshot(NotesDoc, conversation.id, context);
      const failure = (await harness.snapshot(LiveDoc, conversation.id, context))?.runFailure;
      const answer = notes?.answer as Answers[R] | null;
      const corrections = notes?.corrections ?? 0;
      const checked = answer
        ? (question.check?.(answer, corrections > 0, notes?.kept as Answers[R] | undefined) ?? { answer })
        : `Finish now by calling "verdict".`;
      if (typeof checked === "object" && "answer" in checked) return finish(checked);
      if (!answer && failure && failure.reason !== "turn_limit")
        return finish({ unfinished: failure.detail ?? failure.reason });
      const correction: Correction<R> =
        typeof checked === "string"
          ? { retry: checked, unfinished: `the reviewer gave no usable answer: ${checked}` }
          : checked;
      if (agent) (agent.validationErrors ??= []).push(correction.retry);
      if (corrections >= LIMITS.corrections)
        return finish({
          unfinished: answer ? correction.unfinished : (notes?.unfinished ?? correction.unfinished),
        });
      await harness.commit(async (tx) => {
        const next = await tx.doc(NotesDoc, conversation.id);
        next.answer = null;
        next.corrections = corrections + 1;
        if ("keep" in correction) {
          next.kept = correction.keep;
          next.unfinished = correction.unfinished;
        }
        await conversation.admit(tx, { type: "input", content: correction.retry });
      }, context);
    }
  }

  return {
    ask,
    cost: async () => watched.spent,
    // Work still running is stopped without counting as a failure. Opening the file again continues it.
    close: () => harness.close(context),
  };
}

function jobOf(role: Role, size: number): Job {
  if (role === "review" || role === "examples") return size > LARGE ? "reviewLarge" : "review";
  return role === "check" ? "check" : "coordinate";
}

/** The requests of one role that share a text, and how long that text is. */
type Session = { role: Role; size: number };

/** Ask for one specific tool on the last turn. Anthropic refuses this while its models think. */
export function requireTool(modelId: string, name: string) {
  if (modelId.startsWith("anthropic/")) return {};
  return {
    onPayload: (payload: unknown) => ({
      ...(payload as object),
      tool_choice: { type: "function", function: { name } },
    }),
  };
}

/** What is known about the requests that go through the provider: who sends them, and where they are written down. */
type Watched = {
  sessions: Map<string, Session>;
  agents: Map<string, Agent>;
  trace: Trace | undefined;
  spent: number;
};

type Answering = AssistantMessageEvent[];

/** Adds everything a request answers to `heard`, until it is done. Throws when it fails or has gone silent. */
async function listen(
  send: (options: SimpleStreamOptions) => AsyncIterable<AssistantMessageEvent>,
  options: SimpleStreamOptions & { signal: AbortSignal },
  started: () => void,
  heard: Answering = [],
): Promise<Answering> {
  const silent = new AbortController();
  const signal = AbortSignal.any([silent.signal, options.signal]);
  // The model has read the question when the response begins. Its first word can be seconds later, because it may think unseen.
  const events = send({ ...options, signal, onResponse: started })[Symbol.asyncIterator]();
  for (;;) {
    const timer = setTimeout(() => silent.abort(), LIMITS.silentMs);
    const event = await events.next().finally(() => clearTimeout(timer));
    // Pi reads in the message whether to try again, and "timeout" says so.
    if (silent.signal.aborted)
      throw new Error(`timeout: the model sent nothing for ${LIMITS.silentMs / 1000} s`);
    if (event.done) return heard;
    if (event.value.type === "error") throw new Error(event.value.error.errorMessage ?? "the request failed");
    heard.push(event.value);
  }
}

/** What a trace says about an answer. */
const callOf = ({ usage, content }: AssistantMessage) => ({
  tokens: {
    read: usage.input + usage.cacheRead + usage.cacheWrite,
    cached: usage.cacheRead,
    written: usage.output,
  },
  cost: usage.cost.total,
  asked: content.flatMap((part) =>
    part.type === "toolCall" && part.name !== "verdict" ? [{ tool: part.name, args: part.arguments }] : [],
  ),
});

const textOf = (message: Message | undefined) =>
  message?.role !== "user"
    ? ""
    : typeof message.content === "string"
      ? message.content
      : message.content.map((part) => (part.type === "text" ? part.text : "")).join("");

const isWriting = (heard: Answering) => heard.some(({ type }) => /^(text|toolcall)/.test(type));

/** The model at its fastest host. OpenRouter passes over a host that cannot write as much as is asked for, without saying so. */
function atFastest<M extends Model<Api>>(model: M): M {
  const host = HOSTS[model.id];
  const compat = host ? { ...model.compat, openRouterRouting: { order: [host] } } : model.compat;
  return { ...model, maxTokens: LIMITS.answerTokens, ...(compat ? { compat } : {}) };
}

/**
 * Lets a limited number of requests run together. One that is slow is sent a second time, and the answer that is complete
 * first counts, because a run lasts as long as its slowest answer.
 */
function inTurn(provider: Provider, watched: Watched): Provider {
  const { sessions, agents, trace } = watched;
  let running = 0;
  const waiting: (() => void)[] = [];
  const started = new Map<string, Promise<void>>();

  async function* stream(...[model, request, given]: Parameters<Provider["streamSimple"]>) {
    const session = given?.sessionId ?? "";
    const { role, size } = sessions.get(session)!;
    const answers = request.messages.filter((message) => message.role === "assistant").length;
    const isLast = answers >= ROUNDS[role];
    const { promise, resolve: start } = Promise.withResolvers<void>();
    // Give the provider a chance to cache a large prompt without letting one slow host stall every reviewer.
    if (size > LARGE) {
      const first = started.get(session);
      if (first) await first;
      else started.set(session, Promise.race([promise, Bun.sleep(LIMITS.warmupMs)]));
    }
    if (running < LIMITS.atOnce) running++;
    else await new Promise<void>((go) => waiting.push(go));
    const over = new AbortController();
    const signal = AbortSignal.any([over.signal, ...(given?.signal ? [given.signal] : [])]);
    const send = provider.streamSimple.bind(provider, atFastest(model), request);
    const options = { ...given, signal };
    const agent = agents.get(session + textOf(request.messages.find((message) => message.role === "user")));
    /** Sends the question, and writes down how that went. */
    const ask = async (again: boolean, how: typeof options, heard?: Answering) => {
      const call = agent && trace?.call(agent, answers + 1, again);
      const responding = () => {
        call?.responding();
        start();
      };
      try {
        const all = await listen(send, how, responding, heard);
        const last = all.at(-1);
        if (last?.type === "done") {
          watched.spent += last.message.usage.cost.total;
          call?.done(callOf(last.message));
        }
        return all;
      } catch (error) {
        const failure = providerStatus(error).denied ?? error;
        call?.failed(over.signal.aborted ? "The other copy answered first." : (failure as Error).message);
        throw failure;
      }
    };
    try {
      signal.throwIfAborted();
      const heard: Answering = [];
      const requestOptions = isLast ? { ...options, ...requireTool(model.id, "verdict") } : options;
      const first = ask(false, requestOptions, heard);
      // A host may refuse a forced tool. A slow request still needs the same verdict from either copy.
      const retry = await Promise.race([
        first.then(
          () => undefined,
          (error) => (error instanceof CannotRun ? undefined : options),
        ),
        Bun.sleep(LIMITS.slowMs).then(() => requestOptions),
      ]);
      signal.throwIfAborted();
      // A second answer could win just by finding less than one already being written.
      if (retry && !isWriting(heard)) {
        yield* await Promise.any([first, ask(true, retry)]).catch((failure: AggregateError) => {
          for (const error of failure.errors) if (error instanceof CannotRun) throw error;
          return first;
        });
      } else {
        yield* await first;
      }
    } finally {
      over.abort();
      start();
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  }
  return {
    ...provider,
    streamSimple: (model, request, options) =>
      lazyStream(model, async () => stream(model, request, options), undefined, options?.signal),
  };
}
