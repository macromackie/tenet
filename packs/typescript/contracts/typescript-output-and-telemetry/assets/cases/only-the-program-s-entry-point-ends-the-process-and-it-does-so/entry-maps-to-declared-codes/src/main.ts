import { EXIT, type ExitCode } from './exit-codes.ts';
import { parseCount } from './parse.ts';

function run(argv: readonly string[]): ExitCode {
  if (argv.length === 0) {
    return EXIT.usage;
  }

  parseCount(argv[0]!);

  return EXIT.ok;
}

process.exit(run(process.argv.slice(2)));
