// Writes an event after `done`.
import { DONE } from './done.mjs';
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';
import { stopReading } from './stop-reading.mjs';

readRequest(() => {
  stopReading();
  emit(DONE);
  emit({ event: 'progress', text: 'too late' });
});
