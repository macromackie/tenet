// Reports the names of its environment variables and its PATH.
import { env } from 'node:process';
import { DONE } from './done.mjs';
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';
import { stopReading } from './stop-reading.mjs';

readRequest(() => {
  stopReading();

  const names = Object.keys(env);

  emit({ event: 'progress', text: JSON.stringify(names) });
  emit({ event: 'progress', text: env.PATH ?? '' });
  emit(DONE);
});
