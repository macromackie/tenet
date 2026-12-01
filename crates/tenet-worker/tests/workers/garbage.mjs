// Writes a line that is not an event, then keeps running.
import { stderr, stdout } from 'node:process';
import { readRequest } from './read-request.mjs';

readRequest(() => {
  stderr.write('garbage worker started\n');
  stdout.write('this is not json\n');
  setInterval(() => {
    // Keeps the worker running until it is killed.
  }, 1_000);
});
