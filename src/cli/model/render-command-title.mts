/** Renders a command title as typed on the command line. */
import type { CommandSpec } from './types.mts';

/** Input of `renderCommandTitle`. */
type RenderCommandTitleInput = Readonly<{ spec: CommandSpec }>;

/** Renders the command as typed, such as `tenet` or `tenet scan`. */
export function renderCommandTitle({ spec }: RenderCommandTitleInput): string {
  if (spec.verb === 'home') {
    return 'tenet';
  }

  return `tenet ${spec.name}`;
}
