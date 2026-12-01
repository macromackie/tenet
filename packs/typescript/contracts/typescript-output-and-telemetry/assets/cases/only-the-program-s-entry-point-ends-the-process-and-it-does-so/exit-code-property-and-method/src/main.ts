import { EXIT } from './exit-codes.ts';
import { Session } from './session.ts';

const session = new Session();

session.exit();

console.error('process.exit(1) is only called by the old script');
process.exitCode = session.open ? EXIT.failure : EXIT.ok;
