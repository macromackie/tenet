/** Judges one candidate bug as the second reader, with one examiner job. */
import { Option, Result, Schema } from 'effect';
import type { AgentFailure, Candidate, Clause, Failure, SecondReading, SuiteReport, Tool } from '../protocol/index.mts';
import { type ReadSubmittedInput, runExaminerJob } from './run-examiner-job.mts';
import { buildRejection } from './tool-refused.mts';
import type { JudgeCandidateInput } from './types.mts';

const VERDICT_TOOL = 'submit_verdict';

/** Maximum model requests a second-reader judge job may spend before aborting without a submission. */
const JUDGE_MAX_REQUESTS = 10;

const VERDICT_PARAMETERS = {
  additionalProperties: false,
  properties: {
    verdict: {
      description: 'bug: the code breaks what the clause\'s source asks for. intended: the code is right and the clause is wrong or too broad. unclear: the evidence does not settle it.',
      enum: ['bug', 'intended', 'unclear'],
      type: 'string',
    },
    why: {
      description: 'One or two sentences that name the evidence that decided the verdict: a file and line, a test, or a doc sentence.',
      minLength: 1,
      type: 'string',
    },
  },
  required: ['verdict', 'why'],
  type: 'object',
} as const;

const VerdictKind = Schema.Literals(['bug', 'intended', 'unclear']);
const VerdictSubmission = Schema.Struct({ verdict: VerdictKind, why: Schema.String });
const decodeVerdictSubmission = Schema.decodeUnknownResult(VerdictSubmission, { onExcessProperty: 'error' });

const BINDING_SOURCES: ReadonlySet<Clause['source']['type']> = new Set(['pack', 'stated']);

const SECOND_READ_INSTRUCTIONS = [
  'You are the second reader. A check or a keeper reported that the code violates one clause of a contract. That report is a candidate bug.',
  'You judge it before anyone changes the code. Only a candidate you call a bug is fixed, so a wrong `bug` breaks working code, and a wrong `intended` hides a real bug.',
  '',
  'You get the clause and where it came from, the findings, the failing check\'s command and output or the keeper\'s reason, and what the project\'s fixed suite said when one is configured.',
  'Do not trust the report. Read the code the findings point at with the `read` tool, and read the docs, types, tests and callers that bear on it.',
  '',
  'Answer with one verdict:',
  '- `bug`: the code breaks what the clause\'s source really asks for. You can name the input, the line and the behavior that is wrong.',
  '- `intended`: the code is right, and the clause is wrong or too broad. The code does what its docs, tests or callers rely on, and the clause asks for more than its source supports.',
  '- `unclear`: the evidence does not settle it. Say what is missing. A person will be asked.',
  '',
  'Where the clause came from decides the question:',
  '- `stated` or `pack`: a person or a pack wrote the clause, so the clause wins by definition. The only question is whether the evidence shows a real violation. Answer `bug` if it does, and `unclear` if it does not, saying whether the report looks false. Never answer `intended`.',
  '- `derived`: the source line names the evidence the clause was drawn from. Judge the code against that evidence. Answer `bug` when the code breaks what the evidence says, and `intended` when the clause reads more into the evidence than it says.',
  '- `observed`: the clause only records what the code did when it was written, so a failure may be a deliberate change. Answer `bug` only when docs, types, tests or callers show the old behavior is required, and `intended` when the new behavior is consistent and looks deliberate.',
  '',
  'The fixed suite is the project\'s own tests. A test that asserts the reported behavior is strong evidence for `intended` on a derived or observed clause. A passing suite alone proves nothing, since it may not test this behavior.',
  '',
  'Call `submit_verdict` once with two fields:',
  '- `verdict`: `bug`, `intended` or `unclear`, as above.',
  '- `why`: one or two sentences that name the evidence that decided it, such as a file and line, a test name, or a doc sentence.',
  'If the call is refused, the error says why. Fix it and call `submit_verdict` again.',
].join('\n');

type DescribeFailureInput = { readonly failure: Failure };
type DescribeSuiteInput = { readonly suite: Option.Option<SuiteReport> };
type BuildEvidenceLinesInput = { readonly candidate: Candidate };
type BuildVerdictSubmitInput = { readonly clause: Clause };
type ExecuteInput = { readonly arguments: unknown };

function describeFailure({ failure }: DescribeFailureInput): readonly string[] {
  if (failure.by === 'check') {
    const command = JSON.stringify(failure.run);

    return [`A listed check failed. It ran ${command} and printed:`, failure.output];
  }

  return ['The keeper read the code and said the clause is violated, because:', failure.why];
}

function describeSuite({ suite }: DescribeSuiteInput): readonly string[] {
  if (Option.isNone(suite)) {
    return ['No fixed suite is configured for this project.'];
  }

  if (suite.value.hasPassed) {
    return ['The fixed suite passed. It printed:', suite.value.output];
  }

  return ['The fixed suite failed. It printed:', suite.value.output];
}

function buildEvidenceLines({ candidate }: BuildEvidenceLinesInput): readonly string[] {
  const findings = candidate.findings.map((finding) => `- ${JSON.stringify(finding)}`);
  const failures = candidate.failures.flatMap((failure) => [...describeFailure({ failure }), '']);
  const configured = Option.fromUndefinedOr(candidate.suite);
  const suite = describeSuite({ suite: configured });

  return ['Findings (paths from the project root, lines from 1):', ...findings, '', ...failures, ...suite];
}

function buildVerdictSubmit({ clause }: BuildVerdictSubmitInput): Tool {
  const binding = BINDING_SOURCES.has(clause.source.type);

  async function execute({ arguments: toolArguments }: ExecuteInput): Promise<unknown> {
    const decoded = decodeVerdictSubmission(toolArguments);

    if (Result.isFailure(decoded)) {
      throw buildRejection({ problems: [decoded.failure.message], tool: VERDICT_TOOL });
    }

    const { verdict, why } = decoded.success;

    if (why.trim() === '') {
      throw buildRejection({ problems: ['why is blank; name the evidence that decided the verdict'], tool: VERDICT_TOOL });
    }

    if (binding && verdict === 'intended') {
      const problem = `this clause is ${clause.source.type}, so it wins by definition and cannot be the wrong side; answer bug if the evidence shows a real violation, and unclear otherwise`;

      throw buildRejection({ problems: [problem], tool: VERDICT_TOOL });
    }

    return await Promise.resolve(`accepted the verdict ${verdict}`);
  }

  return {
    description: 'Submit your verdict on this candidate bug. A refused call says what to fix.',
    execute,
    name: VERDICT_TOOL,
    parameters: VERDICT_PARAMETERS,
  };
}

function readSecondReading({ submitted }: ReadSubmittedInput): SecondReading {
  const decoded = decodeVerdictSubmission(submitted);
  const { verdict, why } = Result.getOrThrow(decoded);

  return { verdict, why: why.trim() };
}

/**
 * Runs one examiner job that judges a reported violation, and returns its verdict or why the job failed.
 */
export async function judgeCandidate({ candidate, read, runAgent, settings }: JudgeCandidateInput): Promise<AgentFailure | SecondReading> {
  const { clause, contract } = candidate;
  const lines = buildEvidenceLines({ candidate });
  const submit = buildVerdictSubmit({ clause });

  return await runExaminerJob({
    clause,
    contract,
    instructions: SECOND_READ_INSTRUCTIONS,
    job: `second-read-${clause.id}`,
    lines,
    maxRequests: JUDGE_MAX_REQUESTS,
    readSubmitted: readSecondReading,
    runAgent,
    settings,
    submit,
    task: 'Judge this candidate bug.',
    tools: [read],
  });
}
