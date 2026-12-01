import { stat } from 'node:fs/promises';
import process from 'node:process';
import { readFileList } from './list-files.mjs';
import { listSourceFiles } from './list-source-files.mjs';
import { locateOffset } from './locate-offset.mjs';
import { readSources } from './skip-unreadable.mjs';

/**
 * A violation that a check found in one source, before it is located.
 * @typedef {{ readonly label: string, readonly offset: number }} Violation
 */

/**
 * A located violation, as a `TENET_FINDING:` line prints it.
 * @typedef {{ readonly column: number, readonly label: string, readonly line: number, readonly path: string }} Finding
 */

/**
 * @typedef {{ readonly inspect: (input: { scope: string, source: import('./read-source.mjs').Source }) => readonly Violation[] | Promise<readonly Violation[]>, readonly skip?: (file: string) => boolean }} RunCheckInput
 */

/** @typedef {{ readonly inspect: (input: { scope: string }) => readonly Finding[] | Promise<readonly Finding[]> }} RunScopeCheckInput */

const HOLDS = 0;
const VIOLATED = 1;
const ERROR = 2;

/**
 * Run a check on every Rust source file it judges in the scope named by the first argument:
 * read each file, inspect it, and print one `TENET_FINDING:` line per violation. A file that
 * does not tokenize is skipped with a note on standard error. The exit code is 0 when the
 * clause holds, 1 when it is violated, and 2 when the scope cannot be read.
 * @param {RunCheckInput} input How to inspect one source, and which files to leave out.
 * @returns {Promise<void>}
 */
export async function runCheck({ inspect, skip }) {
  await runScopeCheck({
    inspect: async ({ scope }) => {
      const findings = [];

      for (const source of await readSources({ files: await listSourceFiles({ scope, skip }), scope })) {
        for (const violation of await inspect({ scope, source })) {
          findings.push({ ...locateOffset({ offset: violation.offset, text: source.text }), label: violation.label, path: source.path });
        }
      }

      return findings;
    },
  });
}

/**
 * Run a check that reads the scope as a whole, such as its manifests, and print what it finds.
 * When `TENET_FILES` is set, only findings in listed files are printed, since a file read for
 * context is not judged. A scope folder or file list that cannot be read, or a fault of the
 * check itself, ends with exit code 2 and a message on standard error.
 * @param {RunScopeCheckInput} input How to inspect the scope.
 * @returns {Promise<void>}
 */
export async function runScopeCheck({ inspect }) {
  try {
    const scope = process.argv[2] ?? '.';

    if (!(await stat(scope).catch(() => undefined))?.isDirectory()) {
      throw new Error(`the scope folder ${scope} does not exist`);
    }

    const list = await readFileList();
    const listed = list === undefined ? undefined : new Set(list);
    const findings = await inspect({ scope });

    printFindings({ findings: listed === undefined ? findings : findings.filter((finding) => listed.has(finding.path)) });
  } catch (error) {
    process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

    process.exitCode = ERROR;
  }
}

/**
 * Print each finding and set the exit code.
 * @param {{ findings: readonly Finding[] }} input
 */
export function printFindings({ findings }) {
  for (const finding of findings) {
    const { column, label, line, path } = finding;

    process.stdout.write(`TENET_FINDING: ${JSON.stringify({ column, label, line, path })}\n`);
  }

  process.exitCode = findings.length > 0 ? VIOLATED : HOLDS;
}
