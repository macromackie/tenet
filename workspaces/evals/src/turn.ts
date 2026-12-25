// Editors share the order of operations. Each language owns its patch format and sandbox.
import { bool, str } from "@earendil-works/pi-schema";
import { changed, type Files } from "./cases.ts";

export const sessionBudget = { turns: 18, seconds: 300, cost: 1 };

export type Attempt = { steps: { error?: string }[] };

// A failed behavior check is a result. An unanswered review or a final turn error leaves the run incomplete.
export function incomplete(
  reviews: ({ unfinished: string[] } | undefined)[],
  attempts: (Attempt | undefined)[],
) {
  return reviews.some((r) => r?.unfinished.length) || attempts.some((a) => a?.steps.at(-1)?.error);
}

export const independentInstructions = `Before editing or seeing any review, try to disprove the draft.
Write only executable code in the probe field. Test the most likely failure and a nearby case that must keep working.
The runner will execute your code and show you the result next turn. Omit commentary, Markdown and predicted output.`;
export const sessionActions = { verify: bool(), reply: str(), retry: bool(), escalate: str() };
export const sessionInstructions = `Combine your own checks with any review. Fix related issues together.
Check every path to the same result. Test your work and preserve the cases that already work.

If reviewState is "alone", leave verify and retry false and reply empty. Finish when ready.
Otherwise you need a "clear" review of your current files to submit.
When the review is clear and the files are unchanged, submit with verify false.
Edits alone let you keep working. A "pending" review means these files still need review.
When the batch is ready, set verify to true or send a reply to run Tenet once.
For the first review use verify alone or with edits. Only reply to an existing report.
You can include final edits with either. A reply should name the issue and explain an exception
or ask for a failing example. Check earlier messages before reversing a fix.
For "unfinished", set retry to true alone to repeat the exact interrupted command.
If a dispute repeats without new evidence, finish independent work and use escalate alone
to tell the owner the evidence, attempted fix and unresolved issue.
Use false and empty strings for unused fields. Leave all fields empty or false to submit.`;

export type Session = {
  review?: (
    files: Files,
    stopAt: number,
    reply: string,
  ) => Promise<{ feedback: string; cost: number; clear: boolean; unfinished?: string[] }>;
};

type ReviewState = "alone" | "pending" | "open" | "unfinished" | "clear";
type Actions = {
  edits: unknown[];
  probe: string;
  read?: string[];
  search?: string[];
  verify?: boolean;
  reply?: string;
  retry?: boolean;
  escalate?: string;
};

// Some authors put a quoted empty string in an unused text field. Keep the original answer in the transcript.
function actionText(value = "") {
  return /^(?:""|'')$/.test(value.trim()) ? "" : value.trim();
}

export class ReviewSession {
  private state: ReviewState;
  private feedback: string | undefined;
  private earlier: { review: string; reply: string }[] = [];
  private interrupted = "";

  constructor(
    private session: Session,
    private base: Files,
    private stopAt: number,
  ) {
    this.state = session.review ? "pending" : "alone";
  }

  get clear() {
    return this.state === "alone" || this.state === "clear";
  }

  context() {
    return { review: this.feedback, earlier: [...this.earlier], reviewState: this.state };
  }

  command(
    answer: Actions,
    independent = false,
  ): { error?: string; reply?: string; escalate?: boolean; submit?: boolean } {
    if (performance.now() > this.stopAt)
      return { error: "Answer arrived after the deadline. No edits or probe ran." };
    const reply = actionText(answer.reply);
    const escalate = actionText(answer.escalate);
    const probe = actionText(answer.probe);
    const work = answer.edits.length || answer.read?.length || answer.search?.length;
    if (independent) {
      if (!probe || work || reply || escalate || answer.retry || answer.verify)
        return { error: "The independent check needs a probe alone." };
      return {};
    }
    const otherActions = work || probe;
    if (escalate) {
      if (otherActions || reply || answer.verify || answer.retry) return { error: "Use escalate alone." };
      return { escalate: true };
    }
    if (answer.retry) {
      if (this.state !== "unfinished") return { error: "There is no interrupted review to retry." };
      if (otherActions || reply || answer.verify) return { error: "Use retry alone." };
      return { reply: this.interrupted };
    }
    if (!reply && !answer.verify) return otherActions ? {} : { submit: true };
    if (!this.session.review) return { error: "There is no review in this session." };
    if (reply && this.feedback === undefined)
      return { error: "No review to reply to yet. Request the first review with verify and an empty reply." };
    return { reply };
  }

  // A review needs another author turn to act on it, even just to submit.
  async afterTurn(files: Files, step: Receipt<unknown>, reply: string | undefined, available: boolean) {
    if (step.applied.length && this.session.review) this.state = "pending";
    if (reply === undefined || !available) return 0;
    if (!changed(this.base, files).length) {
      step.error = "No code changed. Implement the request before review.";
      return 0;
    }
    return this.run(files, reply);
  }

  async run(files: Files, reply: string) {
    if (!this.session.review) return 0;
    if (this.feedback !== undefined) this.earlier.push({ review: this.feedback, reply });
    const result = await this.session.review(files, this.stopAt, reply);
    this.feedback = result.feedback;
    if (result.unfinished?.length) {
      this.interrupted = reply;
      this.state = "unfinished";
    } else this.state = result.clear ? "clear" : "open";
    return result.cost;
  }
}

type Check = { ok: boolean; output: string };
export type Receipt<T = string> = { applied: string[]; error?: string; probe?: T };

export function receipt(
  step?: Receipt<string | Check> & {
    turn: { answer?: { probe: string; search?: string[] } };
  },
) {
  if (!step) return;
  const { applied, error, probe, turn } = step;
  return {
    applied,
    error,
    probe: typeof probe === "string" ? { ok: true, output: probe } : probe,
    script: turn.answer?.probe,
    searched: turn.answer?.search,
  };
}

type Step = Receipt<string | Check> & {
  turn: { cost: number; error?: string; answer?: Actions };
  seconds: number;
};

type Editor<S extends Step> = {
  base: Files;
  draft: Files;
  session: Session | undefined;
  limits: { turns: number; cost: number };
  spent: number;
  stopAt: number;
  ask: (input: {
    files: Files;
    turnsLeft: number;
    remaining: number;
    last: ReturnType<typeof receipt>;
    independent: boolean;
    context: ReturnType<ReviewSession["context"]> | undefined;
  }) => Promise<S>;
  submitError: (files: Files) => string | undefined;
  edit: (files: Files, answer: NonNullable<S["turn"]["answer"]>) => Files;
  examples: (files: Files, step: S) => Promise<void>;
  probe: (files: Files, script: string) => Promise<NonNullable<S["probe"]>>;
  inspect?: (files: Files, answer: NonNullable<S["turn"]["answer"]>, step: S) => void;
};

// Both editors pay for the same sequence of work. Only the first probe and review overlap.
export async function runTurns<S extends Step>(editor: Editor<S>) {
  const { base, draft, session, limits, spent, stopAt } = editor;
  const reviews = new ReviewSession(session ?? {}, base, stopAt);
  const steps: S[] = [];
  let files = draft;
  let cost = 0;
  let stopped: "owner" | "open" | "finished" | undefined;
  const available = () =>
    steps.length < limits.turns && spent + cost < limits.cost && performance.now() < stopAt;

  async function takeTurn(independent: boolean) {
    const start = performance.now();
    const remaining = Math.ceil(stopAt - start);
    if (remaining <= 0) return;
    const step = await editor.ask({
      files,
      remaining,
      independent,
      turnsLeft: limits.turns - steps.length,
      last: receipt(steps.at(-1)),
      context: session && !independent ? reviews.context() : undefined,
    });
    steps.push(step);
    cost += step.turn.cost;
    const answer = step.turn.answer;
    let reply: string | undefined;
    if (!answer) step.error = step.turn.error ?? "No answer";
    else {
      const command = reviews.command(answer, independent);
      if (command.error) step.error = command.error;
      else if (command.escalate) stopped = "owner";
      else if (command.submit) {
        const error = editor.submitError(files);
        if (error) step.error = error;
        else stopped = reviews.clear ? "finished" : "open";
      } else {
        const updated = await applyTurn(files, step, answer);
        if (updated) {
          files = updated;
          reply = command.reply;
        }
        editor.inspect?.(files, answer, step);
      }
    }
    step.seconds = (performance.now() - start) / 1000;
    cost += await reviews.afterTurn(files, step, reply, available());
  }

  async function applyTurn(current: Files, step: S, answer: NonNullable<S["turn"]["answer"]>) {
    let updated;
    try {
      updated = editor.edit(current, answer);
    } catch (error) {
      step.error = `No edits applied: ${String(error).slice(0, 300)}`;
      return;
    }
    step.applied = changed(current, updated);
    if (step.applied.length) await editor.examples(updated, step);
    const script = actionText(answer.probe);
    if (script && performance.now() < stopAt) {
      try {
        step.probe = await editor.probe(updated, script);
      } catch (error) {
        step.error = `Probe failed: ${String(error).slice(0, 300)}`;
      }
    }
    return updated;
  }

  if (session && available() && changed(base, draft).length) {
    const [, reviewCost] = await Promise.all([takeTurn(true), reviews.run(draft, "")]);
    cost += reviewCost;
  }
  while (available() && !stopped) await takeTurn(false);
  const stop =
    performance.now() > stopAt ? "time" : (stopped ?? (spent + cost >= limits.cost ? "cost" : "turns"));
  return { files, steps, cost, done: stop === "finished", stop };
}
