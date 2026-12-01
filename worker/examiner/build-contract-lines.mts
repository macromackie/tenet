/** The part of an examiner prompt that shows one clause of one contract. */

import type { Clause, Contract, Source } from '../protocol/index.mts';

/** Input of `buildContractLines`. */
type BuildContractLinesInput = { readonly clause: Clause; readonly contract: Contract };

type DescribeSourceInput = { readonly source: Source };

/** Describes a clause's source for a prompt. A stated or pack clause wins by definition, and the sentence says so. */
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

type DescribeFieldInput = { readonly fallback: string; readonly text: string };

/** An empty field is named in words, so the model never sees a blank. */
function describeField({ fallback, text }: DescribeFieldInput): string {
  if (text.trim() === '') {
    return fallback;
  }

  return text;
}

/** Lists the contract, its scope and governed files, the clause with its source and prose, and the whole document. */
export function buildContractLines({ clause, contract }: BuildContractLinesInput): readonly string[] {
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
