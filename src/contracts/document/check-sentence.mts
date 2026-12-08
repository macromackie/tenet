/** Validating a single clause heading sentence. */
import { Result } from 'effect';
import { countCharacters, deriveClauseId } from '../vocabulary/index.mts';
import { SENTENCE_CHARACTERS } from './constants.mts';

/** Input of `checkSentence`. */
type CheckSentenceInput = Readonly<{ sentence: string }>;

function checkSentenceContent({ sentence }: CheckSentenceInput): Result.Result<void, string> {
  if (!sentence.endsWith('.')) {
    const quoted = JSON.stringify(sentence);

    return Result.fail(`the clause sentence ${quoted} does not end with a full stop`);
  }

  if (deriveClauseId({ sentence }).length === 0) {
    const quoted = JSON.stringify(sentence);

    return Result.fail(`the clause sentence ${quoted} has no letter or digit`);
  }

  return Result.void;
}

/** Validates a clause sentence: single line, at most 200 chars, ends with `.`, and has a non-empty slug id. */
export function checkSentence({ sentence }: CheckSentenceInput): Result.Result<void, string> {
  if (countCharacters({ text: sentence }) > SENTENCE_CHARACTERS) {
    return Result.fail('the clause sentence is longer than 200 characters');
  }

  if (sentence.includes('\n') || sentence.includes('\r')) {
    return Result.fail('the clause sentence is more than one line');
  }

  return checkSentenceContent({ sentence });
}
