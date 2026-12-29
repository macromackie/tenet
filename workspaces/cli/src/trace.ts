// What the agents of one run did and when, written to the .tenet folder for `tenet serve` to show.
import { readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Measure } from "./measure.ts";
import { writeJson } from "./memory.ts";

/** One call to a model. All times are in milliseconds since the run began. */
export type Call = {
  turn: number;
  /** Sent because the first copy of the same question was slow or failed. */
  again: boolean;
  from: number;
  /** When the model began to respond. */
  first?: number;
  to?: number;
  /** Tokens read, tokens read from the provider's cache, and tokens written. */
  tokens?: { read: number; cached: number; written: number };
  /** Dollars, by list price. A call that was given up has none, although the provider may bill it. */
  cost?: number;
  asked?: { tool: string; args: unknown }[];
  error?: string;
};
/** What an agent works on, for whoever looks at the trace. */
export type About = { contract?: string; files?: string[]; problems?: string[] };
export type Agent = About & {
  role: string;
  model: string;
  effort: string;
  promptChars?: { shared: number; question: number };
  calls: Call[];
  validationErrors?: string[];
  answer?: unknown;
  unfinished?: string;
};
export type Contracts = { id: string; result?: "kept" | "broken" | "not finished"; reused?: boolean }[];
export type Recorded = {
  started: string;
  branch: string;
  tree: string;
  files: number;
  measurements?: Pick<Measure, "added" | "removed" | "copied" | "perplexity" | "usual">;
  contracts: Contracts;
  agents: Agent[];
  /** Only there once the run has ended. */
  ms?: number;
  open?: number;
  /** How many things that were asked have no answer. */
  unfinished?: number;
};

const KEPT_RUNS = 50;
const SAVE_EVERY_MS = 250;
export const tracesFolder = (folder: string) => join(folder, "traces");

export class Trace {
  readonly #file: string;
  readonly #began = performance.now();
  readonly #run: Recorded;
  #saved = 0;

  constructor(folder: string, about: Pick<Recorded, "branch" | "tree" | "files" | "contracts">) {
    const started = new Date().toISOString();
    this.#file = join(tracesFolder(folder), `${started.replaceAll(":", "-")}.json`);
    this.#run = { started, ...about, agents: [] };
  }

  readonly #now = () => Math.round(performance.now() - this.#began);

  agent(about: Omit<Agent, "calls">): Agent {
    const agent = { ...about, calls: [] };
    this.#run.agents.push(agent);
    return agent;
  }

  /** Writes down one call: when it was sent, when the model began to respond, and how it ended. */
  call({ calls }: Agent, turn: number, again: boolean) {
    const call: Call = { turn, again, from: this.#now() };
    calls.push(call);
    this.#save();
    return {
      responding: () => {
        call.first ??= this.#now();
      },
      done: (answer: Pick<Call, "tokens" | "cost" | "asked">) => {
        Object.assign(call, answer, { to: this.#now() });
        this.#save();
      },
      failed: (error: string) => {
        call.to = this.#now();
        call.error = error;
        this.#save();
      },
    };
  }

  /** A run that asked nobody anything leaves no trace. */
  end(outcome: Pick<Recorded, "contracts" | "open" | "unfinished" | "measurements">) {
    if (this.#run.agents.length === 0) return;
    Object.assign(this.#run, outcome, { ms: this.#now() });
    this.#saved = 0;
    this.#save();
    const folder = dirname(this.#file);
    for (const old of readdirSync(folder).toSorted().slice(0, -KEPT_RUNS)) rmSync(join(folder, old));
  }

  /** Often enough to watch a run while it works, and seldom enough not to slow it. */
  #save() {
    const now = performance.now();
    if (this.#saved > 0 && now - this.#saved < SAVE_EVERY_MS) return;
    writeJson(this.#file, this.#run);
    this.#saved = now;
  }
}
