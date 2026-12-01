// Writes one progress event and exits 0 without `done`.
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';
import { stopReading } from './stop-reading.mjs';

readRequest(() => {
  stopReading();
  emit({ event: 'progress', text: 'about to stop' });
});
