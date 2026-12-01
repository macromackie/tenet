import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { constants } from 'node:os';
import { Option } from 'effect';

/** A process killed by a signal is reported as 128 plus the signal number, as a shell does. */
const SIGNAL_EXIT_BASE = 128;

type ReadCodeInput = Readonly<{ code: unknown; signal: unknown }>;

function readCode({ code, signal }: ReadCodeInput): Option.Option<number> {
  if (typeof code === 'number') {
    return Option.some(code);
  }

  if (typeof signal === 'string' && signal in constants.signals) {
    const value: unknown = Reflect.get(constants.signals, signal);
    const number = Number(value);

    return Option.some(SIGNAL_EXIT_BASE + number);
  }

  return Option.none();
}

/** Wait for a child to exit and return its exit code, or 128 plus the signal that killed it. */
export async function waitForExit(child: ChildProcess): Promise<Option.Option<number>> {
  const values: readonly unknown[] = await once(child, 'exit');
  const [code, signal] = values;

  return readCode({ code, signal });
}
