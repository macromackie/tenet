// Sends back the request line it read as the text of a progress event.
import { DONE } from './done.mjs';
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';
import { stopReading } from './stop-reading.mjs';

readRequest(({ line }) => {
  stopReading();
  emit({ event: 'progress', text: line });
  emit(DONE);
});
