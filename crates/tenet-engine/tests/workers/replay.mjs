// A fake worker for the engine's tests. It is staged as the bundle, so it stands alone.
//
// It reads the request line, saves it as `request.json` in the folder `TENET_REPLAY` names,
// with `model.json` telling whether it received the model key, and then writes each line of
// `events.jsonl` from that folder. The line `"wait"` waits for standard input to close and
// exits 0 without a `done` event. The line `"exit 1"` exits 1 at once.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env, stderr, stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline';

/** The fixture lines that end the replay before its last event. */
const STOPS = new Set(['"wait"', '"exit 1"']);

/**
 * Saves the request line and whether the model key arrived.
 * @type {(request: { folder: string, line: string }) => Promise<void>}
 */
async function saveRequest({ folder, line }) {
  await writeFile(join(folder, 'request.json'), line);
  await writeFile(join(folder, 'model.json'), JSON.stringify({ key: 'OPENROUTER_API_KEY' in env }));
}

/**
 * Reads the event lines of the fixture folder.
 * @type {(folder: string) => Promise<string[]>}
 */
async function readEvents(folder) {
  const text = await readFile(join(folder, 'events.jsonl'), 'utf-8');

  return text.split('\n').filter((each) => each.trim() !== '');
}

/**
 * Ends the replay at a stop line: `"exit 1"` exits 1 at once, `"wait"` waits for the input to close.
 * @type {(stop: string) => void}
 */
function finish(stop) {
  if (stop === '"exit 1"') {
    stderr.write('the fake worker exits 1\n');

    process.exitCode = 1;

    stdin.destroy();
  }
}

/**
 * Saves the request and replays the events of the fixture folder.
 * @type {(line: string) => Promise<void>}
 */
async function replay(line) {
  const folder = env.TENET_REPLAY ?? '';

  await saveRequest({ folder, line });

  for (const event of await readEvents(folder)) {
    if (STOPS.has(event)) {
      finish(event);

      return;
    }

    stdout.write(`${event}\n`);
  }

  stdin.destroy();
}

const input = createInterface({ input: stdin });

/**
 * Reports a failed replay on standard error and exits 1.
 * @type {(error: unknown) => void}
 */
function fail(error) {
  if (error instanceof Error) {
    stderr.write(`the fake worker failed: ${error.message}\n`);
  }

  process.exitCode = 1;

  stdin.destroy();
}

input.once('line', (line) => {
  replay(line).catch(fail);
});
