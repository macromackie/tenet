/** The dispatch table: the handler of each job. */
import { handleAsk } from './ask.mts';
import { handleCheck } from './check.mts';
import { handleExamine } from './examine.mts';
import { handleFix } from './fix.mts';
import type { Handlers } from './handle.mts';
import { handleImprove } from './improve.mts';
import { handleRequire } from './require.mts';
import { handleScan } from './scan.mts';

/** The handler of each job. */
export const handlers = {
  ask: handleAsk,
  check: handleCheck,
  examine: handleExamine,
  fix: handleFix,
  improve: handleImprove,
  require: handleRequire,
  scan: handleScan,
} as const satisfies Handlers;
