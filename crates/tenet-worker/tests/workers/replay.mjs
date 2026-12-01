// Replays the event fixture named by TENET_REPLAY, line by line, after reading the request.
import { createReadStream } from 'node:fs';
import { env, stdout } from 'node:process';
import { createInterface } from 'node:readline';
import { readRequest } from './read-request.mjs';
import { stopReading } from './stop-reading.mjs';

readRequest(() => {
  stopReading();

  const fixture = createInterface({ input: createReadStream(env.TENET_REPLAY ?? '') });

  fixture.on('line', (line) => {
    if (line !== '') {
      stdout.write(`${line}\n`);
    }
  });
});
