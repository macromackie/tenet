/** The brief of one keeper: its contract, its notes, its clause states, its scope and its tools. */
import { Option } from 'effect';
import type { Contract, ReceiptEntry } from '../protocol/index.mts';

/** Input of `buildBrief`. */
type BuildBriefInput = {
  readonly contract: Contract;
  /** The names of the tools the keeper has. */
  readonly tools: readonly string[];
};

type FormatExamInput = { readonly entry: ReceiptEntry };

function formatExam({ entry }: FormatExamInput): string {
  if (entry.exam === undefined) {
    return 'not examined';
  }

  if (entry.exam.passed) {
    return 'exam passed';
  }

  return 'exam failed';
}

type FormatStateInput = { readonly entry: Option.Option<ReceiptEntry>; readonly id: string };

function formatState({ entry: found, id }: FormatStateInput): string {
  if (Option.isNone(found)) {
    return `- ${id}: not in the receipt yet`;
  }

  const entry = found.value;
  const checks = String(entry.checks.length);
  const exam = formatExam({ entry });

  return `- ${id}: settled by ${entry.settled_by}, ${checks} listed checks, ${exam}`;
}

type FormatStatesInput = { readonly contract: Contract };

function formatStates({ contract }: FormatStatesInput): string {
  const entries = contract.receipt?.clauses ?? {};

  const lines = contract.clauses.map((clause) => {
    const entry = Option.fromUndefinedOr(entries[clause.id]);

    return formatState({ entry, id: clause.id });
  });

  return lines.join('\n');
}

/** The fixed part of every keeper's instructions. */
const RULES = [
  'You are the keeper of one contract. You decide whether the project keeps its clauses, and you explain why.',
  'Prefer running a command over reading code: a check that passes or fails is better evidence than an opinion.',
  'When you cannot tell, say `unverified`. Never guess `holds`.',
  'Paths are relative to the project root. Lines are 1-based.',
  'Only a sharpen or a maintain job has `write`. A check or an answer changes no file.',
  '`notes.md` has only `## Scope`, `## Answers` and `## Learned`, in that order. You rewrite `## Learned` alone, with facts about the code that save a future read.',
  'Raise a question only when a person must decide what the contract says or whether the code is wrong. A verdict is never a question: submit it.',
  'Finish every job by calling its submit tool once with the whole answer.',
].join('\n');

/** Builds the instructions of one keeper. It holds only this contract's own text. */
export function buildBrief({ contract, tools }: BuildBriefInput): string {
  const notes = contract.notes ?? '(no notes yet)';
  const governs = contract.governs.map((glob) => `- ${glob}`).join('\n');
  const states = formatStates({ contract });

  return [
    RULES,
    `\n# Your contract: ${contract.name}\n\nFolder: ${contract.dir}\nScope: ${contract.scope}\n\nGoverned globs:\n${governs}`,
    `\nYour tools: ${tools.join(', ')}.`,
    `\n# CONTRACT.md\n\n${contract.document}`,
    `\n# notes.md\n\n${notes}`,
    `\n# Clause states from the receipt\n\n${states}`,
  ].join('\n');
}
