/** The worker's glob rules against the examples that the engine's test reads too. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { Result, Schema } from 'effect';
import { GlobError, isExempt, isGoverned, listGovernsProblems } from '../../protocol/index.mts';

const EXAMPLES = new URL('../../../crates/tenet-contracts/tests/examples/globs.json', import.meta.url);

const Answer = Schema.Literals(['match', 'miss', 'refused']);
const Globs = Schema.Array(Schema.String);
const Example = Schema.Struct({ expected: Answer, globs: Globs, path: Schema.String, rule: Schema.String });
const ExampleList = Schema.Array(Example);
const Examples = Schema.Struct({ exempt: ExampleList, governs: ExampleList });
const decodeExamples = Schema.decodeUnknownResult(Examples, { onExcessProperty: 'error' });

type Answer = typeof Answer.Type;
type Examples = typeof Examples.Type;
type AnswerGovernsInput = { readonly globs: readonly string[]; readonly path: string };
type AnswerExemptInput = AnswerGovernsInput;
type ReadAnswerInput = { readonly isMatch: () => boolean };

async function readExamples(): Promise<Examples> {
  const text = await readFile(EXAMPLES, 'utf-8');
  const value: unknown = JSON.parse(text);

  const decoded = decodeExamples(value);

  return Result.getOrThrow(decoded);
}

/** Only a `GlobError` refuses a glob; any other error fails the test. */
function readFailure(error: unknown): GlobError {
  assert.ok(error instanceof GlobError, 'only a GlobError refuses a glob');

  return error;
}

function readAnswer({ isMatch }: ReadAnswerInput): Answer {
  const matched = Result.try({ catch: readFailure, try: isMatch });

  if (Result.isFailure(matched)) {
    return 'refused';
  }

  if (matched.success) {
    return 'match';
  }

  return 'miss';
}

function answerGoverns({ globs, path }: AnswerGovernsInput): Answer {
  function isMatch(): boolean {
    return isGoverned({ governs: globs, path });
  }

  const answer = readAnswer({ isMatch });
  const problems = listGovernsProblems({ governs: globs });
  const quoted = JSON.stringify(globs);

  assert.equal(problems.length > 0, answer === 'refused', `listGovernsProblems disagrees on ${quoted}`);

  return answer;
}

function answerExempt({ globs, path }: AnswerExemptInput): Answer {
  function isMatch(): boolean {
    return isExempt({ exempt: globs, path });
  }

  return readAnswer({ isMatch });
}

async function checkGovernsExamples(): Promise<void> {
  const { governs } = await readExamples();

  assert.ok(governs.length > 0);

  for (const { expected, globs, path, rule } of governs) {
    const answer = answerGoverns({ globs, path });

    assert.equal(answer, expected, rule);
  }
}

async function checkExemptExamples(): Promise<void> {
  const { exempt } = await readExamples();

  assert.ok(exempt.length > 0);

  for (const { expected, globs, path, rule } of exempt) {
    const answer = answerExempt({ globs, path });

    assert.equal(answer, expected, rule);
  }
}

void describe('glob rules', () => {
  // Clause contract-format/contract-md-starts-with-frontmatter-that-has-name-description: `governs` globs, exclusions and `.contracts`.
  void it('answers every governs example as the engine does', async () => await checkGovernsExamples());
  // Clause contract-format/tenet-toml-at-the-project-root-holds-the-pack-models-budget: `[[exempt]]` paths.
  void it('answers every exempt example as the engine does', async () => await checkExemptExamples());
});
