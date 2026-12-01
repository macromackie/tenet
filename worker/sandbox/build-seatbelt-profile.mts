/** Input of the Seatbelt profile. Every path is a real path, without links. */
type BuildSeatbeltProfileInput = Readonly<{
  hidden: readonly string[];
  readable: readonly string[];
  writable: readonly string[];
}>;

function escapeScheme(value: string): string {
  return value.replaceAll('\\', String.raw`\\`).replaceAll('"', String.raw`\"`);
}

function buildSubpaths(paths: readonly string[]): string {
  return paths.map((entry) => `(subpath "${escapeScheme(entry)}")`).join(' ');
}

/**
 * Build a macOS Seatbelt profile: no network, no reading of user and temporary folders except the listed ones, and
 * writes only to the listed folders. Ported from version 0.37 and not verified on this machine.
 */
export function buildSeatbeltProfile({ hidden, readable, writable }: BuildSeatbeltProfileInput): string {
  const readRules = buildSubpaths([...readable, ...writable]);
  const hiddenRules = hidden.map((entry) => `(deny file-read-data (literal "${escapeScheme(entry)}"))`);
  const writeRules = buildSubpaths(writable);

  return [
    '(version 1)',
    '(deny default)',
    '(allow process-fork process-exec)',
    '(allow signal (target same-sandbox))',
    '(allow process-info* (target same-sandbox))',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    '(allow file-read*)',
    '(allow file-map-executable)',
    '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))',
    `(allow file-read-data ${readRules})`,
    `(allow file-write* ${writeRules} (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty"))`,
    '(deny network*)',
    ...hiddenRules,
  ].join('\n');
}
