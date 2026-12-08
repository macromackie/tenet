/** Reading the 1-based line number of a key within an optional TOML section. */
import { Option } from 'effect';
import type { TomlSection } from '../scan-toml-lines.mts';

/** Input of `readKeyLine`. */
type ReadKeyLineInput = Readonly<{ key: string; section: Option.Option<TomlSection> }>;

/** Returns the 1-based line of `key` in `section`, falling back to the section header line or `1`. */
export function readKeyLine({ key, section }: ReadKeyLineInput): number {
  if (Option.isNone(section)) {
    return 1;
  }

  return section.value.keys.get(key) ?? section.value.headerLine;
}
