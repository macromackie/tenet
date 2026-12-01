import process from 'node:process';
import { listSourceFiles } from './list-source-files.mjs';
import { locateOffset } from './locate-offset.mjs';
import { readSources } from './read-source.mjs';

/**
 * A violation that a check found, before it is located.
 * @typedef {{ readonly label: string, readonly offset: number }} Violation
 */

/**
 * @typedef {{ readonly inspect: (input: { scope: string, source: import('./read-source.mjs').Source }) => readonly Violation[] | Promise<readonly Violation[]>, readonly skip?: (file: string) => boolean }} RunCheckInput
 */

const HOLDS = 0;
const VIOLATED = 1;
const ERROR = 2;

/**
 * Run a check on the scope named by the first argument: read every source file it judges (see
 * `listGovernedFiles`), inspect it, and print one `TENET_FINDING:` line per violation. A file
 * that cannot be read is skipped with a note, and the exit code comes from the other files: 0
 * when the clause holds and 1 when it is violated. It is 2 only when the scope itself cannot be
 * read, or the check fails.
 * @param {RunCheckInput} input How to inspect one source, and which files to leave out.
 * @returns {Promise<void>}
 */
export async function runCheck({ inspect, skip }) {
  try {
    const scope = process.argv[2] ?? '.';
    const findings = [];

    for await (const source of readSources({ files: await listSourceFiles({ scope, skip }), scope })) {
      for (const violation of await inspect({ scope, source })) {
        findings.push({ ...locateOffset({ offset: violation.offset, text: source.text }), label: violation.label, path: source.path });
      }
    }

    printFindings({ findings });
  } catch (error) {
    process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

    process.exitCode = ERROR;
  }
}

/**
 * Print each finding and set the exit code.
 * @param {{ findings: readonly { column: number, label: string, line: number, path: string }[] }} input
 */
export function printFindings({ findings }) {
  for (const finding of findings) {
    const { column, label, line, path } = finding;

    process.stdout.write(`TENET_FINDING: ${JSON.stringify({ column, label, line, path })}\n`);
  }

  process.exitCode = findings.length > 0 ? VIOLATED : HOLDS;
}
