/** Unit tests for Tenet's panic message formatter. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { renderPanicMessage } from 'tenet/cli';
import { assertTextMatch } from './support/index.mts';

const RAW_PANIC_LEAKS = ['backtrace', 'RUST_BACKTRACE', 'panicked', '0: main'] as const;

function checkPanicMessageHasNoBacktrace(): void {
  const message = renderPanicMessage({
    place: ' at src/x.rs:3',
    what: 'index out of bounds\nstack backtrace:\n  0: main',
  });

  const hasPrefix = message.startsWith('error  Tenet stopped on an internal error at src/x.rs:3');
  const headlines = message.split('\n').filter((line) => line.startsWith('error')).length;

  assert.equal(hasPrefix, true);
  assertTextMatch({ expected: true, haystack: message, needle: ': index out of bounds\n' });
  assert.equal(headlines, 1);

  for (const leak of RAW_PANIC_LEAKS) {
    assertTextMatch({ expected: false, haystack: message, needle: leak });
  }
}

void describe('cli failure formatting', () => {
  void it('prints one located panic message without a backtrace', () => {
    checkPanicMessageHasNoBacktrace();
  });
});
