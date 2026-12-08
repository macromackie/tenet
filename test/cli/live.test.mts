/** Unit tests for the live progress line on standard error. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { createLiveLine } from 'tenet/cli';

const SMALL_WIDTH = 12;
const NORMAL_WIDTH = 80;

function checkStrippedAndClampedProgress(): void {
  const chunks: string[] = [];

  function write(text: string): void {
    chunks.push(text);
  }

  const line = createLiveLine({ isEnabled: true, width: SMALL_WIDTH, writer: { write } });

  line.show({ line: 'ab\u{001B}[31mc\u{202E}d\u{0007}e\u{001B}]8;;http://x\u{0007}fghijklmnop' });
  line.clear();

  const output = chunks.join('');

  assert.equal(output, '\r\u{001B}[2Kabcdefghijk\r\u{001B}[2K');
}

function checkDisabledLineDrawsNothing(): void {
  const chunks: string[] = [];

  function write(text: string): void {
    chunks.push(text);
  }

  const line = createLiveLine({ isEnabled: false, width: NORMAL_WIDTH, writer: { write } });

  line.show({ line: 'checking' });
  line.clear();

  const output = chunks.join('');

  assert.equal(output, '');
}

function checkSinkFormatsContractPrefix(): void {
  const chunks: string[] = [];

  function write(text: string): void {
    chunks.push(text);
  }

  const line = createLiveLine({ isEnabled: true, width: NORMAL_WIDTH, writer: { write } });

  line.sink({ contract: 'refunds', text: 'reading clause' });
  line.clear();

  const output = chunks.join('');

  assert.equal(output, '\r\u{001B}[2Krefunds  reading clause\r\u{001B}[2K');
}

void describe('cli live progress line', () => {
  void it('strips terminal escapes and hidden characters and clamps to width', () => {
    checkStrippedAndClampedProgress();
  });

  void it('draws nothing when disabled', () => {
    checkDisabledLineDrawsNothing();
  });

  void it('prefixes contract name when provided to sink', () => {
    checkSinkFormatsContractPrefix();
  });
});
