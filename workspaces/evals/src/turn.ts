// Editors share the order of operations. Each language owns its patch format and sandbox.
import {
  arr,
  bool,
  lit,
  obj,
  str,
  union,
  type Properties,
  type Schema,
  type StaticObject,
} from "@earendil-works/pi-schema";
import { changed, type Files } from "./cases.ts";
import { ask, authorModel, type Turn } from "./model.ts";

export const sessionBudget = { turns: 18, seconds: 300, cost: 1 };

export type Attempt = { steps: { error?: string }[] };

// A failed behavior check is a result. An unanswered review or a final turn error leaves the run incomplete.
export function incomplete(
  reviews: ({ unfinished: string[] } | undefined)[],
  attempts: (Attempt | undefined)[],
) {
  return reviews.some((r) => r?.unfinished.length) || attempts.some((a) => a?.steps.at(-1)?.error);
}

// Verification is part of the time budget. Replaying checks keeps the original deadline decision.
export function verified(stop: string, correct: boolean) {
  return stop === "finished" && correct;
}

export function finishAttempt(
  stop: string,
  { started, stopAt }: { started: number; stopAt: number },
  correct: boolean,
) {
  const finished = performance.now();
  if (finished > stopAt) stop = "time";
  return { stop, seconds: (finished - started) / 1000, passed: verified(stop, correct) };
}

const assertions =
  "Check a changed assumption. Assert what a caller should see on the failing input and a nearby working case.";
const independentInstructions = `Test this draft before editing or seeing any review.
${assertions}
Put only executable code in probe. You will see the result next turn.`;
export function editingInstructions(language: string) {
  return `${language}
Put all actions in one submit call per turn. Use [], "" or false for unused fields.
Each nonempty "replace" must match exactly once after earlier edits. All edits apply together or none do.
Only the files in last.applied changed last turn. Use the current files to retry a rejected batch.
${assertions}
If a check fails, trace the result. Change the expectation only if the request or original behavior proves it wrong.
Rerun last.script after a fix. Edits retire its result. Public examples and any supplied probe run after edits.
To finish after checking the results, reserve a turn with every field empty or false.`;
}
function edit(match = str(), replacement = match) {
  return obj({ path: match, replace: match, with: replacement });
}

export const editActions = {
  edits: arr(edit()),
  probe: str(),
};
const sessionActions = { verify: bool(), reply: str(), retry: bool(), escalate: str() };
export type SessionActions = Partial<StaticObject<typeof sessionActions>>;

type Context = {
  reviewState?: ReviewState | undefined;
  review?: string | undefined;
  turnsLeft?: number;
  last?: ReturnType<typeof receipt>;
};

export function askProbe(probeInstructions: string, input: unknown, timeout: number) {
  const prompt = independentInstructions + "\n" + probeInstructions;
  return ask(authorModel, prompt, input, obj({ probe: str() }), timeout);
}

export async function askEditor<T extends Properties>(
  language: string,
  fields: T,
  input: Context,
  timeout: number,
) {
  const options = sessionOptions(input);
  if (input.last?.cutoff) {
    const maxLength = 1024;
    const one = { minItems: 1, maxItems: 1 };
    const short = str({ minLength: 1, maxLength });
    const choices: Schema<Partial<Actions>>[] = [
      obj({ edits: arr(edit(short, str({ maxLength })), one) }),
      obj({ probe: short }),
    ];
    if (fields.read) choices.push(obj({ read: arr(short, one) }));
    if (fields.search) choices.push(obj({ search: arr(short, one) }));
    if (options.actions.verify) choices.push(obj({ verify: lit(true) }));
    if (options.actions.retry) choices.push(obj({ retry: lit(true) }));
    if (options.actions.reply) choices.push(obj({ reply: short }));
    if (options.actions.escalate) choices.push(obj({ escalate: short }));
    if (!options.submitError) choices.push(obj({}));
    const prompt = `${language}
Your last answer was cut short. Use at most one field in action this turn and one item per list.
For edits, replace one short, unique snippet of current text. Keep each string within ${maxLength} characters.
You can build up changes over several turns. Test separately.
${options.instructions}`;
    const schema = obj({ action: union(choices) });
    const turn = await ask(authorModel, prompt, input, schema, timeout);
    if (!turn.answer) return turn;
    return { ...turn, answer: { edits: [], probe: "", read: [], search: [], ...turn.answer.action } };
  }
  const schema = obj({ ...fields, ...options.actions });
  return ask(
    authorModel,
    editingInstructions(language) + "\n" + options.instructions,
    input,
    schema,
    timeout,
  );
}

export function sessionOptions({ reviewState, review, turnsLeft, last }: Context): {
  actions: Properties;
  instructions: string;
  submitError: string | undefined;
} {
  const actions: Partial<typeof sessionActions> = {};
  const instructions: string[] = [];
  let submitError: string | undefined;
  if (reviewState) {
    actions.escalate = sessionActions.escalate;
    instructions.push("Use escalate alone only if you need an owner decision.");
  }
  const assisted = reviewState && reviewState !== "alone";
  const reviewRequiresEdit = last?.cutoff && (reviewState === "clear" || reviewState === "open");
  if (assisted && turnsLeft === 2 && !reviewRequiresEdit)
    instructions.push("Last chance to request review. Save the next turn to finish.");
  if (turnsLeft === 1) {
    if (assisted && reviewState !== "clear")
      submitError = "Final turn. No further review can run and these files lack a pass.";
    else instructions.push("Final turn.");
  } else if (reviewState === "unfinished") {
    actions.retry = sessionActions.retry;
    submitError = "Review interrupted. Use retry alone to finish it.";
  } else if (assisted) {
    if (!reviewRequiresEdit) actions.verify = sessionActions.verify;
    if (reviewState === "clear") {
      instructions.push(
        reviewRequiresEdit
          ? "These files passed review."
          : "These files passed review. Use verify only with new edits.",
      );
    } else {
      if (reviewState === "open")
        submitError = actions.verify
          ? "Review still open. Fix related callers together and use verify once for the batch."
          : "Review still open. Make one small change or check the finding.";
      else submitError = "These files need review. Use verify once the batch is ready.";
      if (review !== undefined) {
        actions.reply = sessionActions.reply;
        instructions.push(
          "Use reply only for a question or exception, even on unchanged files. It checks edits too. Skip status updates.",
        );
      }
    }
  }
  if (submitError) instructions.push(submitError);
  else if (last?.cutoff) instructions.push("If your checks agree, finish by sending an empty action object.");
  else instructions.push("Finish if your checks agree.");
  return { actions, instructions: instructions.join("\n"), submitError };
}

export type Session = {
  authorLed?: boolean;
  review?: (
    files: Files,
    stopAt: number,
    reply: string,
  ) => Promise<{ feedback: string; cost: number; clear: boolean; unfinished?: string[] }>;
};

type Reviewed = { files: Files; state: "open" | "unfinished" | "clear"; feedback: string; reply: string };
type ReviewState = "alone" | "pending" | Reviewed["state"];
type Actions = SessionActions &
  StaticObject<typeof editActions> & {
    read?: string[];
    search?: string[];
  };

// Some authors put a quoted empty string in an unused text field. Keep the original answer in the transcript.
function actionText(value = "") {
  return /^(?:""|'')$/.test(value.trim()) ? "" : value.trim();
}

export class ReviewSession {
  private reviewed?: Reviewed;
  private changedSinceReview: string[] = [];
  private earlier: { review: string; reply: string }[] = [];

  constructor(
    private session: Session | undefined,
    private base: Files,
    private stopAt: number,
  ) {}

  private get state(): ReviewState {
    if (!this.session?.review) return "alone";
    if (!this.reviewed || this.changedSinceReview.length) return "pending";
    return this.reviewed.state;
  }

  context() {
    const stalePass = this.reviewed?.state === "clear" && this.state === "pending";
    return {
      review: stalePass ? undefined : this.reviewed?.feedback,
      earlier: [...this.earlier],
      reviewState: this.session && this.state,
      changedSinceReview: this.reviewed && this.changedSinceReview,
    };
  }

  command(
    answer: Actions,
    independent = false,
    turnsLeft = Infinity,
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
    const { actions, submitError } = sessionOptions({ ...this.context(), turnsLeft });
    const otherActions = work || probe;
    if (escalate) {
      if (!actions.escalate) return { error: "Escalation is unavailable while drafting." };
      if (otherActions || reply || answer.verify || answer.retry) return { error: "Use escalate alone." };
      return { escalate: true };
    }
    if (answer.retry) {
      if (!actions.retry) return { error: "There is no interrupted review to retry." };
      if (otherActions || reply || answer.verify) return { error: "Use retry alone." };
      return { reply: this.reviewed!.reply };
    }
    if (!reply && !answer.verify) {
      if (otherActions) return {};
      return submitError ? { error: submitError } : { submit: true };
    }
    if ((answer.verify && !actions.verify) || (reply && !actions.reply)) {
      if (actions.retry) return { error: "Use retry alone to finish the interrupted review." };
      if (!actions.verify) return { error: "Review is unavailable this turn." };
      return { error: "No open review to answer. Use verify for new edits." };
    }
    return { reply };
  }

  // A review needs another author turn to act on it, even just to submit.
  afterEdit(files: Files, step: Receipt, reply: string | undefined, available: boolean) {
    if (step.applied.length && this.reviewed) this.changedSinceReview = changed(this.reviewed.files, files);
    if (reply === undefined) return;
    if (!available) {
      step.error ??= "Review skipped. No budget remains for another turn.";
      return;
    }
    if (!changed(this.base, files).length) {
      step.error = "No code changed. Implement the request before review.";
      return;
    }
    if (!reply && (this.state === "open" || this.state === "clear")) {
      step.error ??= "No files changed since review. Use verify only after edits.";
      return;
    }
    return this.run(files, reply);
  }

  async run(files: Files, reply: string) {
    if (!this.session?.review) return 0;
    if (this.reviewed && this.reviewed.state !== "clear")
      this.earlier.push({ review: this.reviewed.feedback, reply });
    const result = await this.session.review(files, this.stopAt, reply);
    let state: Reviewed["state"] = "open";
    if (result.unfinished?.length) state = "unfinished";
    else if (result.clear) state = "clear";
    this.reviewed = { files, state, feedback: result.feedback, reply };
    this.changedSinceReview = [];
    if (state === "clear") this.earlier = [];
    return result.cost;
  }
}

type Check = { ok: boolean; output: string };
export type Receipt = { applied: string[]; error?: string; probe?: Check; reviewWaitSeconds?: number };

export function receipt(steps: Step[]) {
  const last = steps.at(-1);
  if (!last) return;
  const tested = steps.findLastIndex((step) => step.probe);
  const edited = steps.findLastIndex((step) => step.applied.length);
  return {
    applied: last.applied,
    error: last.error,
    cutoff: last.turn.stopReason === "length" || undefined,
    probe: tested >= edited ? steps[tested]?.probe : undefined,
    script: steps[tested]?.turn.answer?.probe,
    searched: last.turn.answer?.search,
  };
}

type Step = Receipt & {
  turn: Turn<Actions>;
  seconds: number;
};

type Editor<S extends Step> = {
  base: Files;
  draft: Files;
  firstEdit?: boolean | undefined;
  prior?: S[] | undefined;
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

export async function runTurns<S extends Step>(editor: Editor<S>) {
  const { base, draft, session, limits, spent, stopAt } = editor;
  const reviews = new ReviewSession(session, base, stopAt);
  const steps: S[] = [];
  let files = draft;
  let cost = 0;
  let stopped: "owner" | "finished" | "edited" | undefined;
  const available = () =>
    steps.length < limits.turns && spent + cost < limits.cost && performance.now() < stopAt;

  // Keep the checkout alive until both jobs stop, even if one fails.
  async function together(work: Promise<void>, review: Promise<number> | undefined) {
    if (!review) return work;
    const [author, bill] = await Promise.allSettled([work.then(() => performance.now()), review]);
    if (author.status === "rejected") throw author.reason;
    if (bill.status === "rejected") throw bill.reason;
    cost += bill.value;
    const step = steps.at(-1);
    if (step) step.reviewWaitSeconds = (performance.now() - author.value) / 1000;
  }

  async function takeTurn(independent: boolean) {
    const start = performance.now();
    const remaining = Math.ceil(stopAt - start);
    if (remaining <= 0) return;
    const turnsLeft = limits.turns - steps.length;
    const step = await editor.ask({
      files,
      remaining,
      independent,
      turnsLeft,
      last: receipt(editor.prior ? [...editor.prior, ...steps] : steps),
      context: session && !independent ? reviews.context() : undefined,
    });
    steps.push(step);
    cost += step.turn.cost;
    const answer = step.turn.answer;
    if (!answer) step.error = step.turn.error ?? "No answer";
    else {
      const command = reviews.command(answer, independent, turnsLeft);
      if (command.error) step.error = command.error;
      else if (command.escalate) stopped = "owner";
      else if (command.submit) {
        const error = editor.submitError(files);
        if (error) step.error = error;
        else stopped = "finished";
      } else {
        const updated = applyTurn(files, step, answer);
        if (updated) {
          files = updated;
          if (editor.firstEdit && step.applied.length) stopped = "edited";
          const checks = check(files, step, actionText(answer.probe));
          await together(checks, reviews.afterEdit(files, step, command.reply, available()));
        }
        editor.inspect?.(files, answer, step);
      }
    }
    step.seconds = (performance.now() - start) / 1000 - (step.reviewWaitSeconds ?? 0);
  }

  function applyTurn(current: Files, step: S, answer: NonNullable<S["turn"]["answer"]>) {
    let updated;
    try {
      updated = editor.edit(current, answer);
    } catch (error) {
      step.error = `No edits applied: ${String(error).slice(0, 300)}`;
      return;
    }
    step.applied = changed(current, updated);
    return updated;
  }

  async function check(updated: Files, step: S, script: string) {
    if (step.applied.length) await editor.examples(updated, step);
    if (script && performance.now() < stopAt) {
      try {
        step.probe = await editor.probe(updated, script);
      } catch (error) {
        step.error = `Probe failed: ${String(error).slice(0, 300)}`;
        step.probe = { ok: false, output: step.error };
      }
    }
  }

  if (session && !session.authorLed && available() && changed(base, draft).length) {
    await together(takeTurn(true), session.review && reviews.run(draft, ""));
  }
  while (available() && !stopped) await takeTurn(false);
  const stop =
    performance.now() > stopAt ? "time" : (stopped ?? (spent + cost >= limits.cost ? "cost" : "turns"));
  return { files, steps, cost, done: stop === "finished", stop };
}
