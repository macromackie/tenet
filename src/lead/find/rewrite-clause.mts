import { Option, Result, Schema } from 'effect';
import type { Failure, Finding, RunAgent, Source, Tool } from '../../protocol/index.mts';
import { buildSubmitTool } from './build-submit-tool.mts';
import { decodeSubmission } from './decode-submission.mts';
import type { FoundCandidate } from './types.mts';

/** Input of `rewriteClause`. `why` is the second reader's reason, and `model` the lead model. */
type RewriteClauseInput = {
  readonly candidate: FoundCandidate;
  readonly model: string;
  readonly read: Tool;
  readonly runAgent: RunAgent;
  readonly why: string;
};

/** A rewrite's outcome: a new sentence, none for drop, or why the job failed. */
export type Rewrite = { readonly costUsd: number; readonly sentence: Result.Result<Option.Option<string>, string> };

type DescribeCandidateInput = { readonly candidate: FoundCandidate };

const REWRITE_JOB = 'rewrite-clause';
const REWRITE_SUBMIT_TOOL = 'submit_rewrite';
const MAX_SENTENCE_CHARS = 200;

const REWRITE_INSTRUCTIONS = [
  'You are the lead of Tenet. A contract says what must stay true of some code, as clauses.',
  'One clause fails on today\'s code, and the second reader judged the code intended: the clause is wrong.',
  'The clause is observed or derived, so Tenet may change it. Rewrite it, or drop it.',
  '',
  'Rewrite it when a narrower or corrected sentence still says something useful and today\'s code satisfies it.',
  `The sentence is plain text of at most ${String(MAX_SENTENCE_CHARS)} characters, ends with a full stop, and may use`,
  'inline code. It must be specific enough that a planted bug would break it. Drop it when nothing useful is left.',
  'Use the read tool to check the code before you write the sentence.',
  '',
  'Submit with `submit_rewrite`: `{ "action": "replace", "sentence": "..." }` or `{ "action": "drop" }`.',
].join('\n');

const ReplaceAction = Schema.Literal('replace');
const DropAction = Schema.Literal('drop');
const Replace = Schema.Struct({ action: ReplaceAction, sentence: Schema.String });
const Drop = Schema.Struct({ action: DropAction });
const RewriteSubmission = Schema.Union([Drop, Replace]);

type RewriteSubmission = typeof RewriteSubmission.Type;

const DROPPED = Option.none<string>();
const DROP = Result.succeed(DROPPED);

/** A clause's source as its source line reads. */
function describeSource(source: Source): string {
  if (source.type === 'stated') {
    const by = Option.fromUndefinedOr(source.by).pipe(Option.getOrElse(() => 'a person'));
    const on = Option.fromUndefinedOr(source.on).pipe(Option.getOrElse(() => 'an unknown date'));

    return `Stated by ${by} on ${on}.`;
  }

  if (source.type === 'derived') {
    return `Derived from ${source.from}.`;
  }

  if (source.type === 'pack') {
    return 'Pack.';
  }

  return 'Observed. It only records what the code did when it was drafted.';
}

function describeFinding(finding: Finding): string {
  const observed = Option.fromUndefinedOr(finding.observed).pipe(Option.map((text) => ` Observed: ${text}.`));
  const expected = Option.fromUndefinedOr(finding.expected).pipe(Option.map((text) => ` Expected: ${text}.`));
  const seen = Option.getOrElse(observed, () => '');
  const wanted = Option.getOrElse(expected, () => '');

  return `- ${finding.path}:${String(finding.line)} ${finding.label}.${seen}${wanted}`;
}

/** A failure: a check's argv and output, or the keeper's reason. */
function describeFailure(failure: Failure): readonly string[] {
  if (failure.by === 'reading') {
    return [`The keeper read the code and reported: ${failure.why}`];
  }

  const argv = JSON.stringify(failure.run);

  return [`The command ${argv} failed. Its output:`, '```', failure.output, '```'];
}

/** Describes a candidate for a prompt: the clause with its source, the failing input, the failure and the findings. */
function describeCandidate({ candidate }: DescribeCandidateInput): string {
  const { clause, contract } = candidate;
  const input = Option.getOrElse(candidate.input, () => 'none recorded');
  const findings = candidate.findings.map((finding) => describeFinding(finding));
  const failures = candidate.failures.flatMap((failure) => describeFailure(failure));

  return [
    `Contract: ${contract.name}`,
    `Clause: ${clause.sentence}`,
    `Source: ${describeSource(clause.source)}`,
    `Prose under the clause: ${clause.prose}`,
    `Failing input: ${input}`,
    ...failures,
    'Findings:',
    ...findings,
  ].join('\n');
}

/** A sentence the contract format accepts: at most 200 characters, ending with a full stop. */
function readSentence(submission: RewriteSubmission): Result.Result<Option.Option<string>, string> {
  if (submission.action === 'drop') {
    return DROP;
  }

  const { sentence } = submission;

  if (sentence.length > MAX_SENTENCE_CHARS || !sentence.endsWith('.')) {
    return Result.fail('the rewritten sentence is longer than 200 characters or does not end with a full stop');
  }

  const kept = Option.some(sentence);

  return Result.succeed(kept);
}

/**
 * The lead's rewrite of an observed or derived clause that the second reader found intended: one lead job with the
 * read tool that submits a new sentence today's code satisfies, or `drop`.
 */
// ast-grep-ignore: function-verbs-typescript -- The lead's brief names this job `rewriteClause`, after the clause rewrite it performs.
export async function rewriteClause({ candidate, model, read, runAgent, why }: RewriteClauseInput): Promise<Rewrite> {
  const submit = buildSubmitTool({ description: 'Submit the rewritten clause, or drop.', name: REWRITE_SUBMIT_TOOL, schema: RewriteSubmission });
  const described = describeCandidate({ candidate });
  const message = `${described}\nThe second reader judged the code intended: ${why}`;
  const conversation = `lead/${candidate.contract.name}`;
  const outcome = await runAgent({ conversation, fork: true, instructions: REWRITE_INSTRUCTIONS, job: REWRITE_JOB, message, model, role: 'lead', submit, tools: [read] });
  const decoded = decodeSubmission({ outcome, schema: RewriteSubmission });
  const sentence = Result.flatMap(decoded, (submission) => readSentence(submission));

  return { costUsd: outcome.costUsd, sentence };
}
