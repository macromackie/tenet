/** Renders the usage line of a command from the command model. */
import { renderArgumentUsage } from './render-argument-usage.mts';
import { renderCommandTitle } from './render-command-title.mts';
import type { CommandSpec } from './types.mts';

/** Input of `renderCommandUsage`. */
type RenderCommandUsageInput = Readonly<{ spec: CommandSpec }>;

/** Renders the usage line of a command, such as `tenet require [flags] <sentence> [path]`. */
export function renderCommandUsage({ spec }: RenderCommandUsageInput): string {
  const title = renderCommandTitle({ spec });
  const argumentUsages = spec.arguments.map((argument) => renderArgumentUsage({ argument }));
  const parts = [title, '[flags]', ...argumentUsages];

  return parts.join(' ');
}
