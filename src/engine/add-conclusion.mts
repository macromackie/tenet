/** Computing report summary counts and actionable `next` command suggestions. */
import { Option } from 'effect';
import type { Reason } from '../contracts/index.mts';
import type { ClauseReport, DecidedBy, Next, Report } from '../report/index.mts';
import { buildStep } from './build-step.mts';
import { chooseForm } from './choose-form.mts';
import { countItems } from './count-items.mts';

/** Decision mechanisms that count toward `summary.by_reading`. */
const READERS: ReadonlySet<DecidedBy> = new Set(['reading', 'second_reader']);

/** Reasons that indicate a clause lacks a current passed exam. */
const UNEXAMINED_REASONS: ReadonlySet<Reason> = new Set(['exam_failed', 'not_examined', 'receipt_stale']);

/** Reasons that indicate a clause could not be decided in this run. */
const UNDECIDED_REASONS: ReadonlySet<Reason> = new Set(['budget', 'keeper_error']);

/** Input of `addConclusion`. */
type AddConclusionInput = Readonly<{ report: Report }>;

type ExplainExamInput = Readonly<{ stale: number; unexamined: number }>;
type BuildFixStepInput = Readonly<{ report: Report; violatedCount: number }>;
type ViolatedContractsInput = Readonly<{ violatedContracts: readonly string[] }>;
type BuildScanStepInput = Readonly<{ stale: number; unexamined: number; untrusted: number }>;
type CountReasonsInput = Readonly<{ clauses: readonly ClauseReport[]; wantedReasons: ReadonlySet<Reason> }>;
type ClausesOnlyInput = Readonly<{ clauses: readonly ClauseReport[] }>;
type QuestionsCountInput = Readonly<{ questions: number }>;
type UnreadCountInput = Readonly<{ unread: number }>;
type UndecidedCountInput = Readonly<{ undecided: number }>;
type UntrustedCountInput = Readonly<{ untrusted: number }>;

function explainExam({ stale, unexamined }: ExplainExamInput): string {
  if (stale === unexamined) {
    const staleNoun = countItems({ noun: 'clause', number: stale });
    const pronoun = chooseForm({ many: 'their', number: stale, one: 'its' });

    return `${staleNoun} changed after ${pronoun} exam.`;
  }

  const unexaminedNoun = countItems({ noun: 'clause', number: unexamined });
  const verb = chooseForm({ many: 'need', number: unexamined, one: 'needs' });

  return `${unexaminedNoun} ${verb} a passed exam.`;
}

function countByReasons({ clauses, wantedReasons }: CountReasonsInput): number {
  return clauses.filter((clause) => clause.reason !== undefined && wantedReasons.has(clause.reason)).length;
}

function pickFixCommand({ violatedContracts }: ViolatedContractsInput): string {
  const first = violatedContracts[0];

  if (violatedContracts.length === 1 && first !== undefined) {
    return `tenet fix ${first}`;
  }

  return 'tenet fix';
}

function buildFixStep({ report, violatedCount }: BuildFixStepInput): Option.Option<Next> {
  const violatedContracts = report.contracts
    .filter((contract) => contract.clauses.some((clause) => clause.state === 'violated'))
    .map((contract) => contract.name);

  if (violatedContracts.length === 0) {
    return Option.none();
  }

  const command = pickFixCommand({ violatedContracts });
  const noun = countItems({ noun: 'clause', number: violatedCount });
  const verb = chooseForm({ many: 'are', number: violatedCount, one: 'is' });
  const step = buildStep({ command, why: `${noun} ${verb} violated.` });

  return Option.some(step);
}

function formatUntrustedPhrase({ untrusted }: UntrustedCountInput): Option.Option<string> {
  if (untrusted === 0) {
    return Option.none();
  }

  const noun = countItems({ noun: 'clause', number: untrusted });
  const verb = chooseForm({ many: 'have', number: untrusted, one: 'has' });

  return Option.some(`${noun} ${verb} a check that cannot be trusted on the code as it is.`);
}

function formatExamPart({ stale, unexamined }: ExplainExamInput): Option.Option<string> {
  if (unexamined === 0) {
    return Option.none();
  }

  const text = explainExam({ stale, unexamined });

  return Option.some(text);
}

function buildScanStep({ stale, unexamined, untrusted }: BuildScanStepInput): Option.Option<Next> {
  const examPart = formatExamPart({ stale, unexamined });
  const repairPart = formatUntrustedPhrase({ untrusted });
  const parts = [...Option.toArray(examPart), ...Option.toArray(repairPart)];

  if (parts.length === 0) {
    return Option.none();
  }

  const why = parts.join(' ');
  const step = buildStep({ command: 'tenet scan', why });

  return Option.some(step);
}

function buildUnreadStep({ unread }: UnreadCountInput): Option.Option<Next> {
  if (unread === 0) {
    return Option.none();
  }

  const noun = chooseForm({ many: 'clauses', number: unread, one: 'clause' });
  const verb = chooseForm({ many: 'need', number: unread, one: 'needs' });
  const step = buildStep({ command: 'tenet check', why: `Set OPENROUTER_API_KEY to read the ${noun} that ${verb} it.` });

  return Option.some(step);
}

function buildUndecidedStep({ undecided }: UndecidedCountInput): Option.Option<Next> {
  if (undecided === 0) {
    return Option.none();
  }

  const noun = countItems({ noun: 'clause', number: undecided });

  const step = buildStep({
    command: 'tenet check',
    why: `${noun} could not be decided. Raise the budget with --budget, or run the check again.`,
  });

  return Option.some(step);
}

function countUnexamined({ clauses }: ClausesOnlyInput): Readonly<{ stale: number; unexamined: number }> {
  const stale = clauses.filter((clause) => clause.reason === 'receipt_stale').length;

  // A pack clause with no exam waits for its pack, which ships the exam, so `tenet scan` would not give it one.
  const packUnexamined = clauses.filter(
    (clause) => clause.reason === 'not_examined' && clause.source.type === 'pack',
  ).length;

  const totalUnexamined = countByReasons({ clauses, wantedReasons: UNEXAMINED_REASONS });
  const unexamined = Math.max(0, totalUnexamined - packUnexamined);

  return { stale, unexamined };
}

function buildReasonSteps({ clauses }: ClausesOnlyInput): readonly Next[] {
  const { stale, unexamined } = countUnexamined({ clauses });
  const unread = clauses.filter((clause) => clause.reason === 'no_model').length;
  const untrusted = clauses.filter((clause) => clause.reason === 'check_error').length;
  const undecided = countByReasons({ clauses, wantedReasons: UNDECIDED_REASONS });
  const scanStep = buildScanStep({ stale, unexamined, untrusted });
  const unreadStep = buildUnreadStep({ unread });
  const undecidedStep = buildUndecidedStep({ undecided });

  return [...Option.toArray(scanStep), ...Option.toArray(unreadStep), ...Option.toArray(undecidedStep)];
}

function buildReviewStep({ questions }: QuestionsCountInput): Option.Option<Next> {
  if (questions === 0) {
    return Option.none();
  }

  const noun = countItems({ noun: 'question', number: questions });
  const verb = chooseForm({ many: 'need', number: questions, one: 'needs' });
  const step = buildStep({ command: 'tenet review', why: `${noun} ${verb} you.` });

  return Option.some(step);
}

function countClauseTotals({ clauses }: ClausesOnlyInput): Readonly<{
  byReading: number;
  byScript: number;
  cached: number;
  holds: number;
  unverified: number;
  violated: number;
}> {
  const holds = clauses.filter((clause) => clause.state === 'holds').length;
  const violated = clauses.filter((clause) => clause.state === 'violated').length;
  const unverified = clauses.filter((clause) => clause.state === 'unverified').length;
  const byScript = clauses.filter((clause) => clause.by === 'script').length;
  const byReading = clauses.filter((clause) => READERS.has(clause.by)).length;
  const cached = clauses.filter((clause) => clause.cached).length;

  return { byReading, byScript, cached, holds, unverified, violated };
}

/** Populates clause/question counts in `report.summary` and appends the resulting `next` commands. */
export function addConclusion({ report }: AddConclusionInput): Report {
  const clauses = report.contracts.flatMap((contract) => contract.clauses);
  const counts = countClauseTotals({ clauses });
  const questions = report.questions.length;
  const fixStep = buildFixStep({ report, violatedCount: counts.violated });
  const reasonSteps = buildReasonSteps({ clauses });
  const reviewStep = buildReviewStep({ questions });
  const steps = [...Option.toArray(fixStep), ...reasonSteps, ...Option.toArray(reviewStep)];

  return {
    ...report,
    next: [...report.next, ...steps],
    summary: {
      ...report.summary,
      by_reading: counts.byReading,
      by_script: counts.byScript,
      cached: counts.cached,
      holds: counts.holds,
      questions,
      unverified: counts.unverified,
      violated: counts.violated,
    },
  };
}
