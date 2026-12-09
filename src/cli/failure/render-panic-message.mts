/** Formats an unexpected internal error into one located stderr message with no backtrace. */

/** Input of `renderPanicMessage`. */
type RenderPanicMessageInput = Readonly<{
  place: string;
  what: string;
}>;

function formatLocation(place: string): string {
  const trimmed = place.trim();

  if (trimmed.length === 0) {
    return '';
  }

  return ` in ${trimmed}`;
}

/** Formats an unexpected internal error into one located stderr message with no backtrace. */
export function renderPanicMessage({ place, what }: RenderPanicMessageInput): string {
  const first = what.split(/\r?\n/v)[0] ?? '';
  const location = formatLocation(place);

  return [
    `error  Tenet stopped on an internal error${location}: ${first}`,
    '  code      panic',
    '  help      This is a bug in Tenet. Report it with the command you ran.',
    '',
  ].join('\n');
}
