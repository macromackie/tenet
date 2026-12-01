import { stderr, stdout } from './output.ts';

stderr.write('adding three numbers\n');
stdout.write(`${[3, 4, 5].reduce((sum, value) => sum + value, 0)}\n`);
