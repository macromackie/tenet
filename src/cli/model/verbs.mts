/** The seven CLI verbs, declared once in the order listed by help and reference output. */
import type { CommandSpec } from './types.mts';

const SCAN = {
  arguments: [
    {
      allowsMany: true,
      help: 'Scan only the code under this path.',
      isRequired: false,
      name: 'path',
    },
  ],
  examples: [
    {
      command: 'tenet scan',
      why: 'Draft contracts for the whole project and examine their keepers.',
    },
    {
      command: 'tenet scan packages/api',
      why: 'Scan one folder.',
    },
  ],
  name: 'scan',
  summary:
    'Sorts code into pieces, drafts contracts, appoints and examines keepers, syncs the pack, and reports violations and proposed splits.',
  verb: 'scan',
  who: 'Lead, examiner, keepers',
} as const satisfies CommandSpec;

const CHECK = {
  arguments: [
    {
      allowsMany: true,
      help: 'A path, to check only the contracts that govern a file under it, or a contract name.',
      isRequired: false,
      name: 'target',
    },
  ],
  examples: [
    {
      command: 'tenet check',
      why: 'Check the contracts whose code changed.',
    },
    {
      command: 'tenet check --all',
      why: 'Check every contract.',
    },
    {
      command: 'tenet check refunds',
      why: 'Check one contract.',
    },
  ],
  name: 'check',
  summary: 'Asks every keeper whose code changed whether its contract still holds.',
  verb: 'check',
  who: 'Scripts first, then keepers',
} as const satisfies CommandSpec;

const FIX = {
  arguments: [
    {
      allowsMany: false,
      help: 'The contract or the path to repair.',
      isRequired: false,
      name: 'target',
    },
  ],
  examples: [
    {
      command: 'tenet fix',
      why: 'Repair every violated clause.',
    },
    {
      command: 'tenet fix api-timeouts',
      why: 'Repair one contract.',
    },
  ],
  name: 'fix',
  summary: 'Repairs violated clauses with patches that every affected keeper accepts.',
  verb: 'fix',
  who: 'Lead, keepers',
} as const satisfies CommandSpec;

const REVIEW = {
  arguments: [
    {
      allowsMany: false,
      help: 'The id of the question to answer.',
      isRequired: false,
      name: 'question',
    },
    {
      allowsMany: false,
      help: 'The key of the option to choose.',
      isRequired: false,
      name: 'answer',
    },
  ],
  examples: [
    {
      command: 'tenet review',
      why: 'Walk the open questions one at a time.',
    },
    {
      command: 'tenet review q-3fa9c1d2 y',
      why: 'Answer one question without a prompt.',
    },
    {
      command: 'tenet review --json',
      why: 'List the open questions.',
    },
  ],
  name: 'review',
  summary: 'Walks the open questions one at a time, or answers one.',
  verb: 'review',
  who: 'Nobody',
} as const satisfies CommandSpec;

const REQUIRE = {
  arguments: [
    {
      allowsMany: false,
      help: 'The clause: one sentence that ends with a full stop.',
      isRequired: true,
      name: 'sentence',
    },
    {
      allowsMany: false,
      help: 'The code the clause is about.',
      isRequired: false,
      name: 'path',
    },
  ],
  examples: [
    {
      command: 'tenet require "A refund never exceeds its charge." packages/billing',
      why: 'State a clause for the billing code.',
    },
  ],
  name: 'require',
  summary: 'Adds a stated clause to the right contract, or starts a new contract.',
  verb: 'require',
  who: 'Lead, keeper',
} as const satisfies CommandSpec;

const ASK = {
  arguments: [
    {
      allowsMany: false,
      help: 'The contract whose keeper answers.',
      isRequired: true,
      name: 'contract',
    },
    {
      allowsMany: false,
      help: 'What to ask. With no question, the keeper explains the state of its contract.',
      isRequired: false,
      name: 'question',
    },
  ],
  examples: [
    {
      command: 'tenet ask refunds "Can I round refunds to the nearest cent?"',
      why: 'Ask before you write the code.',
    },
    {
      command: 'tenet ask refunds',
      why: 'Hear the state of a contract.',
    },
  ],
  name: 'ask',
  summary: 'Talks to a keeper. With no question, the keeper explains the state of its contract.',
  verb: 'ask',
  who: 'Keeper',
} as const satisfies CommandSpec;

const IMPROVE = {
  arguments: [
    {
      allowsMany: true,
      help: 'Improve only the code under this path.',
      isRequired: false,
      name: 'path',
    },
  ],
  examples: [
    {
      command: 'tenet improve --budget 5',
      why: 'Improve the weakest pieces for at most five dollars.',
    },
  ],
  name: 'improve',
  summary: 'Runs the whole loop on the weakest piece first, within a budget.',
  verb: 'improve',
  who: 'Lead, examiner, keepers',
} as const satisfies CommandSpec;

/** The seven verbs, in the order the help and the reference list them. */
export const VERBS = [SCAN, CHECK, FIX, REVIEW, REQUIRE, ASK, IMPROVE] as const satisfies readonly CommandSpec[];
