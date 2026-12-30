// Editors share the order of operations. Each language owns its patch format and sandbox.
import {
  arr,
  bool,
  obj,
  oneOf,
  opt,
  str,
  type Properties,
  type StaticObject,
} from "@earendil-works/pi-schema";
import { ownerDecision } from "@tenet/cli/cli";
import skill from "../../../skills/tenet/SKILL.md" with { type: "text" };
import { changed, type Files } from "./cases.ts";
import { ask, authorModel, type Turn } from "./model.ts";

export const sessionBudget = { turns: 18, seconds: 300, cost: 1 };
// The editor has actions for review and replies. Installation and PR instructions belong in the CLI skill.
export const tenetSkill = skill.slice(skill.indexOf("# Tenet\n"), skill.indexOf("\n## ")).trim();
const skillPrompt = "\n" + tenetSkill + "\nUse verify for tenet, reply for tenet reply and retry to resume.";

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

const handoffInstructions = `The first applied edit ends this draft. Make it before writing a new test.
Use next="edit" while reading or if you can name a specific edit still needed.
Use next="test" when ready to check the change. Omit probe and write the test next turn.
Use next="finish" when no test remains to write. Supply any existing check in probe.`;

const assertions =
  "Use the smallest input that shows the reported problem. Check the result the caller asked for and one nearby case that should keep working.";
const independentInstructions = `Test this draft before editing or seeing any review.
${assertions}
Put only executable code in probe. You will see the result next turn.`;
const finishInstructions = `${assertions}
Before reversing a fix, test the disputed case. Keep the expected result unless the request or original behavior proves it wrong.`;
export const rerun = "@rerun";
const canPlanTest = (turns: number | undefined) => turns !== undefined && turns >= 3;

export function editingInstructions(language: string, firstEdit = false) {
  return `${language}
Put the actions for this turn in one submit call. Omit unused fields.
Use short, unique matches. Each nonempty "replace" must match exactly once after earlier edits. All edits apply together or none do.
Only the files in last.applied changed last turn. Use the current files to retry a rejected batch.
Public examples and any supplied probe run after edits. Edits retire earlier results.
${firstEdit ? handoffInstructions : finishInstructions}`;
}
function edit(match = str(), replacement = match) {
  return obj({ path: match, replace: match, with: replacement });
}

export const editActions = {
  edits: opt(arr(edit())),
  probe: opt(str()),
};
const sessionActions = {
  next: oneOf(["edit", "test", "finish"]),
  verify: opt(bool()),
  reply: opt(str()),
  retry: opt(bool()),
  escalate: opt(str()),
  finish: opt(bool()),
};
export type SessionActions = Partial<StaticObject<typeof sessionActions>>;

type Context = {
  reviewState?: ReviewState | undefined;
  review?: string | undefined;
  firstEdit?: boolean;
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
  const limits: Record<string, Properties[string]> = {};
  const prompt = {
    task: editingInstructions(language, input.firstEdit),
    skill: options.skill,
    actions: options.instructions,
  };
  if (input.last?.cutoff) {
    const maxLength = 1024;
    const short = str({ minLength: 1, maxLength });
    limits.edits = opt(arr(edit(short, str({ maxLength })), { maxItems: 1 }));
    limits.probe = opt(str({ maxLength }));
    for (const key of ["read", "search"]) if (fields[key]) limits[key] = opt(arr(short, { maxItems: 1 }));
    for (const key of ["reply", "escalate"]) if (options.actions[key]) limits[key] = opt(str({ maxLength }));
    prompt.actions = `Your answer was cut short. Keep this turn small. Send at most one edit. Limit strings to ${maxLength} characters. You can include a check.\n${prompt.actions}`;
  }
  const schema = obj({ ...fields, ...options.actions, ...limits });
  const parameters = input.firstEdit
    ? {
        ...schema,
        not: { required: ["probe"], properties: { next: { const: "test" }, probe: { minLength: 1 } } },
      }
    : schema;
  return ask(authorModel, prompt, input, parameters, timeout);
}

export function sessionOptions({ reviewState, review, turnsLeft, last, firstEdit }: Context): {
  actions: Properties;
  skill: string;
  instructions: string;
  submitError: string | undefined;
} {
  const actions: Record<string, Properties[string]> = {};
  const instructions: string[] = [];
  let submitError: string | undefined;
  if (last?.script && !firstEdit)
    instructions.push(`With your final edit, put "${rerun}" in probe to repeat last.script.`);
  if (reviewState) {
    actions.escalate = sessionActions.escalate;
    if (last?.probe && !last.probe.ok)
      instructions.push(
        last.original
          ? "Isolate the failed assertion. The same probe on the original code (last.original) may have stopped earlier. Check the expected result against the request or prior behavior. Fix real failures even after a pass."
          : "This test failed on unchanged code. If it reproduces the request, try your fix now with the same test. Read more only for a missing edit location.",
      );
    instructions.push("Use escalate alone only for a decision the request and code cannot settle.");
  }
  const assisted = reviewState && reviewState !== "alone";
  if (reviewState && reviewState !== "unfinished" && canPlanTest(turnsLeft)) {
    actions.next = opt(oneOf(["test"]));
    instructions.push('Use next="test" without a probe only if an open question needs a separate test turn.');
  }
  if (assisted && turnsLeft === 2)
    instructions.push("Last chance to review the final edit. Save the next turn to finish.");
  if (turnsLeft === 1) {
    if (assisted && reviewState !== "clear")
      submitError = "Final turn. No further review can run and these files lack a pass.";
    else instructions.push("Final turn.");
  } else if (reviewState === "unfinished") {
    actions.retry = sessionActions.retry;
    submitError = "Review interrupted. Use retry alone to finish it.";
  } else if (assisted) {
    actions.verify = sessionActions.verify;
    if (reviewState === "clear") {
      instructions.push("Review passed. Finish your checks. Use verify only with new edits.");
    } else if (reviewState === "disputed") {
      submitError =
        turnsLeft === 2
          ? "Fix the issue and verify now, or escalate to the owner."
          : "Fix the issue and verify, check new evidence before replying, or escalate to the owner.";
    } else {
      if (last?.cutoff) submitError = "Use verify when the last edit is ready for review.";
      else if (reviewState === "open")
        submitError =
          "Test the reported case and the nearest valid exception. Fix related failures together and verify. If the code is right, reply with the rule and observed result.";
      else submitError = "Use verify for review. It can run with edits, a probe or a planned test.";
      if (review !== undefined) {
        actions.reply = sessionActions.reply;
        instructions.push(
          "Use reply for a question or an exception backed by evidence. It checks edits too. Skip status updates.",
        );
      }
    }
  }
  if (last?.next === "edit") instructions.push("Check whether the planned edit is still needed.");
  if (firstEdit) actions.next = sessionActions.next;
  else if (submitError) instructions.push(submitError);
  else {
    actions.finish = sessionActions.finish;
    instructions.push(
      "If the request is met and checks pass, send finish=true by itself now. Continue only for a failing check or a specific unmet requirement.",
    );
  }
  return { actions, skill: assisted ? skillPrompt : "", instructions: instructions.join("\n"), submitError };
}

export type Session = {
  review?: (
    files: Files,
    stopAt: number,
    reply: string,
  ) => Promise<{
    feedback: string;
    cost: number;
    clear: boolean;
    unfinished?: string[];
    noCoverage?: boolean;
  }>;
};

type Reviewed = {
  files: Files;
  state: "open" | "disputed" | "unfinished" | "clear";
  feedback: string;
  reply: string;
};
type ReviewState = "alone" | "pending" | Reviewed["state"];
export type Actions = SessionActions &
  StaticObject<typeof editActions> & {
    read?: string[];
    search?: string[];
  };

// Some authors put a quoted empty string in an unused text field. Keep the original answer in the transcript.
function actionText(value = "") {
  return /^(?:""|'')$/.test(value.trim()) ? "" : value.trim();
}

export class ReviewSession {
  stop?: "uncovered";
  private reviewed?: Reviewed;
  private changedSinceReview: string[] = [];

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
      lastReply: this.reviewed?.state === "clear" ? undefined : this.reviewed?.reply || undefined,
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
    const work = answer.edits?.length || answer.read?.length || answer.search?.length;
    if (independent) {
      if (!probe || work || reply || escalate || answer.retry || answer.verify || answer.finish)
        return { error: "The independent check needs a probe alone." };
      return {};
    }
    const { actions, submitError } = sessionOptions({ ...this.context(), turnsLeft });
    const otherActions = work || probe || (actions.next && answer.next === "test");
    if (answer.finish) {
      if (otherActions || reply || escalate || answer.verify || answer.retry)
        return { error: "Nothing applied. Send finish=true by itself after checking the results." };
      return submitError ? { error: submitError } : { submit: true };
    }
    if (escalate) {
      if (!actions.escalate) return { error: "Escalation is unavailable while drafting." };
      if (otherActions || reply || answer.verify || answer.retry)
        return {
          error: "Nothing applied. Continue working without escalate, or ask the owner a question by itself.",
        };
      return { escalate: true };
    }
    if (answer.retry) {
      if (!actions.retry) return { error: "There is no interrupted review to retry." };
      if (otherActions || reply || answer.verify) return { error: "Use retry alone." };
      return { reply: this.reviewed!.reply };
    }
    if (!reply && !answer.verify) return otherActions ? {} : { error: submitError ?? "Choose an action." };
    if ((answer.verify && !actions.verify) || (reply && !actions.reply)) {
      if (actions.retry) return { error: "Use retry alone to finish the interrupted review." };
      if (!actions.verify) return { error: "Review is unavailable this turn." };
      if (this.state === "disputed" && submitError) return { error: submitError };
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
    if (!reply && this.state !== "pending" && this.state !== "unfinished") {
      step.error ??= "No files changed since review. Use verify only after edits.";
      return;
    }
    return this.run(files, reply);
  }

  async run(files: Files, reply: string) {
    if (!this.session?.review) return 0;
    const result = await this.session.review(files, this.stopAt, reply);
    let state: Reviewed["state"] = "open";
    if (result.unfinished?.length) {
      state = "unfinished";
      if (result.noCoverage) this.stop = "uncovered";
    } else if (result.clear) state = "clear";
    // Only the footer invites replies. A quote from a file can include the command.
    else if (
      result.feedback.includes("   " + ownerDecision) &&
      !/^After editing, .*\n.*tenet reply "/m.test(result.feedback)
    )
      state = "disputed";
    this.reviewed = { files, state, feedback: result.feedback, reply };
    this.changedSinceReview = [];
    return result.cost;
  }

  checkedEvidence() {
    if (this.reviewed?.state === "disputed") this.reviewed.state = "open";
  }
}

type Check = { ok: boolean; output: string };
export type Receipt = {
  independent?: boolean;
  editRejected?: boolean;
  applied: string[];
  error?: string;
  probe?: Check;
  original?: Check;
  exampleSeconds?: number;
  probeSeconds?: number;
  reviewWaitSeconds?: number;
};

export function receipt(steps: Step[]) {
  const last = steps.at(-1);
  if (!last) return;
  const tested = steps.findLastIndex((step) => step.probe);
  const edited = steps.findLastIndex((step) => step.applied.length);
  return {
    applied: last.applied,
    next: last.applied.length ? last.turn.answer?.next : undefined,
    error: last.error,
    cutoff: last.turn.stopReason === "length" || undefined,
    original: tested >= edited ? steps[tested]?.original : undefined,
    probe: tested >= edited ? steps[tested]?.probe : undefined,
    script: steps.findLast((step) => step.probe && actionText(step.turn.answer?.probe) !== rerun)?.turn.answer
      ?.probe,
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
    !reviews.stop && steps.length < limits.turns && spent + cost < limits.cost && performance.now() < stopAt;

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
    const last = receipt(editor.prior ? [...editor.prior, ...steps] : steps);
    const step = await editor.ask({
      files,
      remaining,
      independent,
      turnsLeft,
      last,
      context: session && !independent ? reviews.context() : undefined,
    });
    let finished: number | undefined;
    step.independent = independent;
    steps.push(step);
    cost += step.turn.cost;
    const answer = step.turn.answer;
    if (!answer) step.error = step.turn.error ?? "No answer";
    else {
      const probe = actionText(answer.probe);
      const command = reviews.command(answer, independent, turnsLeft);
      if (command.error) step.error = command.error;
      else if (probe === rerun && (!last?.script || independent))
        step.error = "No edits applied. There is no saved test to rerun. Supply a new probe.";
      else if (command.escalate) stopped = "owner";
      else if (command.submit) {
        const error = editor.submitError(files);
        if (error) step.error = error;
        else stopped = "finished";
      } else {
        const updated = applyTurn(files, step, answer);
        const previous = actionText(last?.script);
        const script = probe === rerun ? previous : probe;
        if (!independent) editor.inspect?.(updated ?? files, answer, step);
        if (updated) {
          files = updated;
          if (editor.firstEdit && step.applied.length) stopped = "edited";
          const planned = session && answer.next === "test" && !script && canPlanTest(turnsLeft);
          const review = reviews.afterEdit(files, step, command.reply, available());
          async function checks() {
            await check(files, step, script);
            if (planned && !step.error && available() && !editor.submitError(files)) {
              // A planned test sees the edit, never the concurrent verdict.
              finished = performance.now();
              await takeTurn(true);
            }
          }
          await together(checks(), review);
        }
        const inspected = answer.read?.length || answer.search?.length || (step.probe && script !== previous);
        if (!independent && inspected && !step.error && command.reply === undefined)
          reviews.checkedEvidence();
      }
    }
    step.seconds = ((finished ?? performance.now()) - start) / 1000 - (step.reviewWaitSeconds ?? 0);
  }

  function applyTurn(current: Files, step: S, answer: NonNullable<S["turn"]["answer"]>) {
    let updated;
    try {
      updated = editor.edit(current, answer);
    } catch (error) {
      step.editRejected = true;
      step.error = `No edits applied: ${String(error).slice(0, 300)}`;
      return;
    }
    step.applied = changed(current, updated);
    return updated;
  }

  async function check(updated: Files, step: S, script: string) {
    if (step.applied.length) {
      const start = performance.now();
      await editor.examples(updated, step);
      step.exampleSeconds = (performance.now() - start) / 1000;
    }
    if (!script || performance.now() >= stopAt) return;

    async function probe(files: Files) {
      try {
        return await editor.probe(files, script);
      } catch (error) {
        const output = `Probe failed: ${String(error).slice(0, 300)}`;
        step.error ??= output;
        return { ok: false, output };
      }
    }

    const start = performance.now();
    step.probe = await probe(updated);
    if (
      (session || editor.firstEdit) &&
      !step.probe.ok &&
      performance.now() < stopAt &&
      changed(base, updated).length
    )
      step.original = await probe(base);
    step.probeSeconds = (performance.now() - start) / 1000;
  }

  function opening() {
    const last = editor.prior?.at(-1);
    if (!last?.applied.length || last.probe?.ok === false || editor.submitError(draft)) return;
    const plan = last.turn.answer?.next;
    if (plan === "test" && !last.probe) return "test";
    if (plan === "finish" || plan === "test") return "finish";
  }

  const timing: { openingWaitSeconds?: number } = {};
  if (session && available() && changed(base, draft).length) {
    const next = opening();
    if (next === "test") await together(takeTurn(true), session.review && reviews.run(draft, ""));
    else if (next === "finish" && session.review) {
      const started = performance.now();
      cost += await reviews.run(draft, "");
      timing.openingWaitSeconds = (performance.now() - started) / 1000;
    }
  }
  while (available() && !stopped) await takeTurn(false);
  const stop =
    performance.now() > stopAt
      ? "time"
      : (stopped ?? reviews.stop ?? (spent + cost >= limits.cost ? "cost" : "turns"));
  return { files, steps, ...timing, cost, done: stop === "finished", stop };
}
