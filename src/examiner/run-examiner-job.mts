/** Runs one examiner job on one clause of one contract. */
import type { AgentFailure, Clause, Contract, RunAgent, Settings, Source, Tool } from '../protocol/index.mts';
import { ExaminerRefused } from './examiner-refused.mts';

/** The role every examiner job runs as. */
const ROLE = 'examiner';

type DescribeSourceInput = { readonly source: Source };
type DescribeFieldInput = { readonly fallback: string; readonly text: string };
type BuildContractLinesInput = { readonly clause: Clause; readonly contract: Contract };
type RefuseSelfGradingInput = { readonly settings: Settings };

function describeSource({ source }: DescribeSourceInput): string {
  switch (source.type) {
    case 'derived': {
      return `derived from ${source.from}. The clause claims only what that evidence supports.`;
    }
    case 'observed': {
      return 'observed. The clause records what the code did when it was written, and no person asked for it.';
    }
    case 'pack': {
      return 'pack. A pack of rules shipped this clause, so the clause wins by definition.';
    }
    case 'stated': {
      const by = source.by ?? 'a person';
      const on = source.on ?? 'an unknown date';

      return `stated by ${by} on ${on}. A person wrote this clause, so the clause wins by definition.`;
    }
  }
}

function describeField({ fallback, text }: DescribeFieldInput): string {
  if (text.trim() === '') {
    return fallback;
  }

  return text;
}

function buildContractLines({ clause, contract }: BuildContractLinesInput): readonly string[] {
  const scope = describeField({ fallback: 'the project root', text: contract.scope });
  const prose = describeField({ fallback: 'none.', text: clause.prose });
  const governed = contract.governed.map((path) => `- ${path}`);
  const source = describeSource({ source: clause.source });

  return [
    `Contract: ${contract.name} (${contract.title}). ${contract.description}`,
    `Contract folder: ${contract.dir}`,
    `Scope: ${scope}`,
    '',
    `Clause id: ${clause.id}`,
    `Clause: ${clause.sentence}`,
    `Source: ${source}`,
    `Prose of the clause: ${prose}`,
    '',
    'Governed files, as paths from the project root:',
    ...governed,
    '',
    'The contract document (CONTRACT.md):',
    contract.document,
  ];
}

function refuseSelfGrading({ settings }: RefuseSelfGradingInput): void {
  const { examiner, keeper } = settings.models;

  if (examiner === keeper) {
    const message = `the examiner model ${JSON.stringify(examiner)} is also the keeper's model, and a keeper never grades itself`;

    throw new ExaminerRefused({ message });
  }
}

/** Input of the function that turns a job's submission into its result. */
export type ReadSubmittedInput = { readonly submitted: unknown };

type RunExaminerJobInput<Result> = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly instructions: string;
  readonly job: string;
  readonly lines: readonly string[];
  readonly maxRequests?: number;
  readonly readSubmitted: (input: ReadSubmittedInput) => Result;
  readonly runAgent: RunAgent;
  readonly settings: Settings;
  readonly submit: Tool;
  readonly task: string;
  readonly tools: readonly Tool[];
};

/**
 * Runs one job as the examiner, with the examiner model, on a fork of the contract's examiner conversation, so no
 * job sees another's turns.
 */
export async function runExaminerJob<Result>(input: RunExaminerJobInput<Result>): Promise<AgentFailure | Result> {
  const { clause, contract, instructions, job, lines, maxRequests, readSubmitted, runAgent, settings, submit, task, tools } = input;

  refuseSelfGrading({ settings });

  const contractLines = buildContractLines({ clause, contract });
  const ask = `${task} Submit it with ${submit.name}.`;
  const message = [...contractLines, '', ...lines, '', ask].join('\n');

  const outcome = await runAgent({
    conversation: `examiner/${contract.name}`,
    fork: true,
    instructions,
    job,
    ...(maxRequests !== undefined && { maxRequests }),
    message,
    model: settings.models.examiner,
    role: ROLE,
    submit,
    tools,
  });

  if ('failed' in outcome) {
    return outcome.failed;
  }

  return readSubmitted({ submitted: outcome.submitted });
}
