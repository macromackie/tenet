// Writes one event and is killed by a signal.
import { kill, pid, stderr } from 'node:process';
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';

readRequest(() => {
  emit({ event: 'progress', text: 'about to die' });
  stderr.write('dying now\n', () => {
    kill(pid, 'SIGKILL');
  });
});
