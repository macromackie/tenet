// Starts a child process, reports both process ids, and ignores its input closing.
import { spawn } from 'node:child_process';
import { execPath, pid, stdin } from 'node:process';
import { emit } from './emit.mjs';
import { readRequest } from './read-request.mjs';

readRequest(() => {
  const child = spawn(execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });

  stdin.on('end', () => {
    // The input closing is ignored on purpose.
  });
  stdin.resume();
  emit({ event: 'progress', text: JSON.stringify({ child: child.pid, worker: pid }) });
  setInterval(() => {
    // Keeps the worker running until it is killed.
  }, 1_000);
});
