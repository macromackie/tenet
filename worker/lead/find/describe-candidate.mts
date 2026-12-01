import { Option } from 'effect';
import type { Failure, Finding, Source } from '../../protocol/index.mts';
import type { FoundCandidate } from './types.mts';

/** Input of `describeCandidate`. */
type DescribeCandidateInput = { readonly candidate: FoundCandidate };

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
export function describeCandidate({ candidate }: DescribeCandidateInput): string {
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
