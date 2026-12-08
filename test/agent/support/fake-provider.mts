/** A local OpenAI-compatible endpoint for the agent runtime's tests. It never reaches a model and needs no key. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import { Option, Schema } from 'effect';
import { CallLog } from './call-log.mts';
import { TestError } from './test-error.mts';

/** What the fake answers for one turn: a tool call or a text, and the cost it reports, if any. */
export type FakeTurn = {
  readonly call?: { readonly arguments: object; readonly tool: string };
  readonly reportedUsd?: number;
  readonly text?: string;
};

/** Dollars per prompt token and per completion token in the listing. */
type FakePrices = { readonly completion: number; readonly prompt: number };

/** Input of a `planTurn`: the raw request body and the number of assistant messages it holds. */
export type PlanTurnInput = { readonly body: string; readonly turn: number };

/**
 * Input of `startFakeProvider`. Turn `k` answers a request that already holds `k` assistant messages, or `planTurn`
 * picks the turn from the request when given. A request whose body holds `holdOn` is never answered: the fake keeps it
 * open until it closes. `models` are the model ids the listing names, `test/model` by default.
 */
type StartFakeProviderInput = {
  readonly holdOn?: string;
  readonly models?: readonly string[];
  readonly planTurn?: (input: PlanTurnInput) => FakeTurn;
  readonly prices: FakePrices;
  readonly reasoningByModel?: Readonly<Record<string, unknown>>;
  readonly turns: readonly FakeTurn[];
};

/** A running fake endpoint. */
export type FakeProvider = {
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
  /** The number of chat requests held open so far. */
  readonly readHeld: () => number;
  /** The turn number of each chat request served so far. */
  readonly readRequests: () => readonly number[];
};

/** Tokens the fake reports for every turn. */
const USAGE = { completion_tokens: 100, prompt_tokens: 1_000, total_tokens: 1_100 } as const;

const OtherFields = Schema.Record(Schema.String, Schema.Unknown);
const RoleField = Schema.Struct({ role: Schema.String });
const ChatMessage = Schema.StructWithRest(RoleField, [OtherFields]);
const ChatMessages = Schema.Array(ChatMessage);
const MessagesField = Schema.Struct({ messages: ChatMessages });
const ChatBody = Schema.StructWithRest(MessagesField, [OtherFields]);
const ChatJson = Schema.fromJsonString(ChatBody);

const decodeChat = Schema.decodeUnknownOption(ChatJson, { onExcessProperty: 'error' });

const CHUNK_BASE = { created: 1, id: 'fake', model: 'test/model', object: 'chat.completion.chunk' } as const;

type WriteChunkInput = { readonly chunk: object; readonly response: ServerResponse };

function writeChunk({ chunk, response }: WriteChunkInput): void {
  const line = JSON.stringify({ ...CHUNK_BASE, ...chunk });

  response.write(`data: ${line}\n\n`);
}

type WriteTurnInput = { readonly response: ServerResponse; readonly turn: FakeTurn };

type WriteTextInput = { readonly response: ServerResponse; readonly text: string };

function writeText({ response, text: content }: WriteTextInput): void {
  const delta = { choices: [{ delta: { content, role: 'assistant' }, index: 0 }] };
  const finish = { choices: [{ delta: {}, finish_reason: 'stop', index: 0 }] };

  writeChunk({ chunk: delta, response });
  writeChunk({ chunk: finish, response });
}

type WriteCallInput = { readonly call: NonNullable<FakeTurn['call']>; readonly response: ServerResponse };

function writeCall({ call, response }: WriteCallInput): void {
  const toolArguments = JSON.stringify(call.arguments);
  const toolCall = { function: { arguments: toolArguments, name: call.tool }, id: `call-${call.tool}`, index: 0, type: 'function' };
  const calls = { choices: [{ delta: { role: 'assistant', tool_calls: [toolCall] }, index: 0 }] };
  const finish = { choices: [{ delta: {}, finish_reason: 'tool_calls', index: 0 }] };

  writeChunk({ chunk: calls, response });
  writeChunk({ chunk: finish, response });
}

/** Input of `writeContent`: one fake turn and its response, as for `writeTurn`. */
type WriteContentInput = WriteTurnInput;

function writeContent({ response, turn }: WriteContentInput): void {
  if (turn.call === undefined) {
    writeText({ response, text: turn.text ?? '' });

    return;
  }

  writeCall({ call: turn.call, response });
}

function writeTurn({ response, turn }: WriteTurnInput): void {
  const cost = turn.reportedUsd;
  const usage = { choices: [], usage: { ...USAGE, ...(cost !== undefined && { cost }) } };

  response.writeHead(200, { 'content-type': 'text/event-stream' });
  writeContent({ response, turn });
  writeChunk({ chunk: usage, response });
  response.end('data: [DONE]\n\n');
}

/** The one model the listing names unless a test names others. */
const DEFAULT_MODELS = ['test/model'] as const;

type WriteListingInput = Pick<StartFakeProviderInput, 'models' | 'prices' | 'reasoningByModel'> & { readonly response: ServerResponse };

function writeListing({ models = DEFAULT_MODELS, prices, reasoningByModel, response }: WriteListingInput): void {
  const completion = String(prices.completion);
  const prompt = String(prices.prompt);

  const data = models.map((id) => {
    const base = { context_length: 64_000, id, pricing: { completion, prompt } };

    if (reasoningByModel !== undefined && id in reasoningByModel) {
      return { ...base, reasoning: reasoningByModel[id] };
    }

    return base;
  });

  const listing = JSON.stringify({ data });

  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(listing);
}

type ServeInput = StartFakeProviderInput & {
  readonly held: CallLog<number>;
  readonly request: IncomingMessage;
  readonly requests: CallLog<number>;
  readonly response: ServerResponse;
};

/** Input of `isHeld`. */
type IsHeldInput = Pick<ServeInput, 'held' | 'holdOn'> & { readonly body: string };

/** Whether the request is one the fake holds open, which it counts. */
function isHeld({ body, held, holdOn }: IsHeldInput): boolean {
  if (holdOn === undefined || !body.includes(holdOn)) {
    return false;
  }

  held.record(1);

  return true;
}

/** Input of `answerChat`. */
type AnswerChatInput = Pick<ServeInput, 'planTurn' | 'requests' | 'response' | 'turns'> & { readonly body: string };

type PickTurnInput = Pick<AnswerChatInput, 'turns'> & { readonly turn: number };

/** The turn its assistant messages count, the last turn for any later request. */
function pickTurn({ turn, turns }: PickTurnInput): FakeTurn {
  const last = Math.min(turn, turns.length - 1);

  return turns[last] ?? {};
}

/** Answers a chat request with the turn `planTurn` picks, or the turn its assistant messages count. */
function answerChat({ body, planTurn, requests, response, turns }: AnswerChatInput): void {
  const decoded = decodeChat(body);
  const chat = Option.getOrThrow(decoded);
  const turn = chat.messages.filter((message) => message.role === 'assistant').length;

  requests.record(turn);

  if (planTurn !== undefined) {
    const planned = planTurn({ body, turn });

    writeTurn({ response, turn: planned });

    return;
  }

  const picked = pickTurn({ turn, turns });

  writeTurn({ response, turn: picked });
}

async function serveRequest(input: ServeInput): Promise<void> {
  const { request, response } = input;

  if (request.url?.endsWith('/models') === true) {
    writeListing({ ...input, response });

    return;
  }

  const body = await text(request);

  if (isHeld({ ...input, body })) {
    return;
  }

  answerChat({ ...input, body });
}

type ReadPortInput = { readonly server: Server };

async function readPort({ server }: ReadPortInput): Promise<number> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = server.address();

  if (typeof address !== 'object' || address === null) {
    throw new TestError({ message: 'the fake provider listens on no port' });
  }

  return address.port;
}

/** Starts the fake on a free local port. */
export async function startFakeProvider(input: StartFakeProviderInput): Promise<FakeProvider> {
  const requests = new CallLog<number>();
  const held = new CallLog<number>();

  // The listener takes the request and the response as one rest parameter, so it names both without two parameters.
  const server = createServer((...exchange) => {
    const [request, response] = exchange;

    void serveRequest({ ...input, held, request, requests, response });
  });

  const port = await readPort({ server });

  async function close(): Promise<void> {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  }

  function readHeld(): number {
    return held.readEntries().length;
  }

  function readRequests(): readonly number[] {
    return requests.readEntries();
  }

  return { baseUrl: `http://127.0.0.1:${String(port)}/api/v1`, close, readHeld, readRequests };
}
