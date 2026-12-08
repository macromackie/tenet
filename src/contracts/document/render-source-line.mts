/** Rendering a clause's source line, or returning `Option.none()` for an unnamed stated clause. */
import { Option } from 'effect';
import type { Source } from '../vocabulary/index.mts';

/** Input of `renderSourceLine`. */
type RenderSourceLineInput = Readonly<{ source: Source }>;

/** Renders a clause's source line, or `Option.none()` when a stated clause has no author or date. */
export function renderSourceLine({ source }: RenderSourceLineInput): Option.Option<string> {
  switch (source.type) {
    case 'derived': {
      return Option.some(`Derived from ${source.from}.`);
    }
    case 'observed': {
      return Option.some('Observed.');
    }
    case 'pack': {
      return Option.some('Pack.');
    }
    case 'stated': {
      if (source.by !== undefined && source.on !== undefined) {
        return Option.some(`Stated by ${source.by} on ${source.on}.`);
      }

      return Option.none();
    }
  }
}
