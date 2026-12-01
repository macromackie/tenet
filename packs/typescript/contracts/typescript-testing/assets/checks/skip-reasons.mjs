/** Find each skipped or quarantined test that gives no reason. */
import { indexLines, runCheck } from './lib/index.mjs';
import { TEST_FILE, listTestCalls, readText } from './test-calls.mjs';

const SKIP_MEMBERS = new Set(['fixme', 'skip', 'skipIf', 'todo']);
const SKIP_ROOTS = new Set(['xdescribe', 'xit', 'xtest']);
const SKIP_OPTIONS = new Set(['skip', 'todo']);
const MARKERS = new Set(['fixme', 'skip', 'skipped', 'skipping', 'tbd', 'todo', 'xxx']);
const MIN_WORDS = 2;

/**
 * Tell whether a comment says why: at least two words besides a bare marker such as `TODO`.
 * @param {{ text: string }} input
 * @returns {boolean}
 */
function givesReason({ text }) {
  const words = text.replaceAll(/^\/\/|^\/\*+|\*+\/$|^\s*\*/gmu, ' ').split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '' && !MARKERS.has(word.toLowerCase()));

  return words.length >= MIN_WORDS;
}

/**
 * The skip options, such as `skip: true`, in the object arguments of the call, with whether each gives a string reason.
 * @param {{ call: import('./test-calls.mjs').TestCall, code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {readonly { offset: number, reasoned: boolean }[]}
 */
function listSkipOptions({ call, code, partners }) {
  const options = [];

  for (const arg of call.args.filter((entry) => code[entry.start]?.value === '{')) {
    for (let index = arg.start + 1; index < arg.end - 1; index += 1) {
      const [token, next, value] = [code[index], code[index + 1], code[index + 2]];
      const inObject = ['{', ','].includes(code[index - 1]?.value ?? '');

      if (token?.kind === 'identifier' && SKIP_OPTIONS.has(token.value) && inObject && next?.value === ':' && value?.value !== 'false') {
        options.push({ offset: token.start, reasoned: (readText({ token: value }) ?? '') !== '' });
      }

      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return options;
}

/**
 * The skipped tests of one test source that name no reason.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const lineOf = indexLines({ text: source.text });
  const comments = source.tokens.filter((token) => token.kind === 'comment');
  const violations = [];

  const hasComment = (line) => comments.some((comment) => givesReason({ text: comment.value }) && (lineOf(comment.start) === line || lineOf(comment.end - 1) === line - 1));

  for (const call of listTestCalls({ source }).filter((entry) => ['annotation', 'case', 'suite'].includes(entry.kind))) {
    const token = code[call.index];
    const line = lineOf(token.start);
    const [first] = call.args;
    const conditional = first !== undefined && !['string', 'template'].includes(code[first.start]?.kind ?? '') && call.args.length > 1;
    const reasonArgument = conditional && call.args.slice(1).some((arg) => readText({ token: code[arg.start] }) !== undefined && arg.end - arg.start === 1);
    const skipped = SKIP_ROOTS.has(call.root) || call.members.some((member) => SKIP_MEMBERS.has(member));

    if (skipped && !reasonArgument && !hasComment(line)) {
      violations.push({ label: 'this test is skipped without a reason; add a comment that says why and when it can run again', offset: token.start });
    }

    for (const option of listSkipOptions({ call, code, partners }).filter((entry) => !entry.reasoned && !hasComment(line))) {
      violations.push({ label: 'this test is skipped without a reason; give a reason string or a comment that says why', offset: option.offset });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !TEST_FILE.test(file) });
