/** Renders a positional argument for a CLI usage line. */
import type { ArgumentSpec } from './types.mts';

/** Input of `renderArgumentUsage`. */
type RenderArgumentUsageInput = Readonly<{ argument: ArgumentSpec }>;

function pickRepeatSuffix({ argument }: RenderArgumentUsageInput): string {
  if (argument.allowsMany) {
    return '...';
  }

  return '';
}

/** Renders a positional argument for a usage line, such as `<sentence>` or `[path]...`. */
export function renderArgumentUsage({ argument }: RenderArgumentUsageInput): string {
  const suffix = pickRepeatSuffix({ argument });

  if (argument.isRequired) {
    return `<${argument.name}>${suffix}`;
  }

  return `[${argument.name}]${suffix}`;
}
