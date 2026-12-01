/** What the keepers' fake ports were given, in the order they were called. */
import type { AgentInput, Event, IsolatedInput } from '../../../protocol/index.mts';

/** What the fakes recorded so far, oldest first. */
export type SeenEntries = {
  readonly events: readonly Event[];
  readonly jobs: readonly AgentInput[];
  readonly opened: readonly string[];
  readonly sandbox: readonly IsolatedInput[];
};

/** Keeps each emitted event, agent job, opened or closed tree, and sandbox call. */
export class SeenLog {
  readonly #events: Event[] = [];
  readonly #jobs: AgentInput[] = [];
  readonly #opened: string[] = [];
  readonly #sandbox: IsolatedInput[] = [];

  /** Adds an event the keepers emitted. */
  recordEvent(event: Event): void {
    this.#events.push(event);
  }

  /** Adds a job the keepers gave the agent runtime. */
  recordJob(job: AgentInput): void {
    this.#jobs.push(job);
  }

  /** Adds the root of a tree that was opened, or `closed` when one was closed. */
  recordOpened(root: string): void {
    this.#opened.push(root);
  }

  /** Adds a command the keepers ran in the sandbox. */
  recordSandbox(call: IsolatedInput): void {
    this.#sandbox.push(call);
  }

  /** Everything recorded so far. */
  readEntries(): SeenEntries {
    return { events: [...this.#events], jobs: [...this.#jobs], opened: [...this.#opened], sandbox: [...this.#sandbox] };
  }
}
