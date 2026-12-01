// Reports that it started, then runs until its input closes, and ends the job as cancelled.
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';
import { waitForEnd } from './wait-for-end.mjs';

readRequest(() => {
  emit({ event: 'progress', text: 'waiting for input to close' });
  waitForEnd(() => {
    emit({
      cost_usd: 0,
      error: { code: 'cancelled', message: 'input closed' },
      event: 'done',
      ok: false,
      requests: 0,
    });
  });
});
