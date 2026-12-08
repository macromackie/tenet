/** Describes who authored a clause in plain words. */
import { Option } from 'effect';
import { cleanLine } from '../../clean/index.mts';
import type { Source } from '../../model/index.mts';

type FormatStatedPartInput = { readonly prefix: string; readonly value: Option.Option<string> };

/** Input of `describeSource`. */
type DescribeSourceInput = { readonly source: Source };

function formatStatedPart({ prefix, value }: FormatStatedPartInput): string {
  const formatted = Option.map(value, (text) => `${prefix}${cleanLine({ text })}`);

  return Option.getOrElse(formatted, () => '');
}

/** Returns the plain-English provenance description of a clause `Source`. */
export function describeSource({ source }: DescribeSourceInput): string {
  switch (source.type) {
    case 'derived': {
      return `derived from ${cleanLine({ text: source.from })}`;
    }
    case 'observed': {
      return 'observed in the code';
    }
    case 'pack': {
      return 'shipped by a pack';
    }
    case 'stated': {
      const byOption = Option.fromNullishOr(source.by);
      const onOption = Option.fromNullishOr(source.on);
      const byPart = formatStatedPart({ prefix: ' by ', value: byOption });
      const onPart = formatStatedPart({ prefix: ' on ', value: onOption });

      return `stated${byPart}${onPart}`;
    }
  }
}
