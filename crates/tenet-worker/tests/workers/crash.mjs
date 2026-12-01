// Writes thirty lines to standard error and a `done` event, then exits 1.
import { stderr } from 'node:process';
import { DONE } from './done.mjs';
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';
import { stopReading } from './stop-reading.mjs';

readRequest(() => {
  stopReading();

  for (let index = 1; index <= 30; index += 1) {
    stderr.write(`crash line ${String(index)}\n`);
  }

  emit(DONE);

  process.exitCode = 1;
});
