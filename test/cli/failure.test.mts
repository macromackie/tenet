/** Unit tests for Tenet's panic message formatter. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { renderPanicMessage } from 'tenet/cli';
import { assertTextMatch } from './support/index.mts';

const STACK_FRAME_LEAKS = ['at runCli', 'run-cli.mts', 'at executeCli'] as const;

function checkPanicMessageHasNoBacktrace(): void {
  const message = renderPanicMessage({
    place: 'tenet',
    what: 'unexpected failure\n    at runCli (src/cli/run-cli.mts:12:5)\n    at executeCli (src/tenet.mts:86:3)',
  });

  const hasPrefix = message.startsWith('error  Tenet stopped on an internal error in tenet: unexpected failure\n');
  const headlines = message.split('\n').filter((line) => line.startsWith('error')).length;

  assert.equal(hasPrefix, true);
  assert.equal(headlines, 1);

  for (const leak of STACK_FRAME_LEAKS) {
    assertTextMatch({ expected: false, haystack: message, needle: leak });
  }
}

function checkEmptyPlaceOmitsLocation(): void {
  const message = renderPanicMessage({
    place: '',
    what: 'boom',
  });

  const hasPrefix = message.startsWith('error  Tenet stopped on an internal error: boom\n');

  assert.equal(hasPrefix, true);
}

void describe('cli failure formatting', () => {
  void it('prints one located panic message without a backtrace', () => {
    checkPanicMessageHasNoBacktrace();
  });

  void it('omits the location suffix when place is empty', () => {
    checkEmptyPlaceOmitsLocation();
  });
});
