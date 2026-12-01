/** The instructions of a shadow rewrite job. */

import { MAX_GENERATOR_INPUTS } from './constants.mts';

/** What the lead is told before it writes one clean version of a piece. */
export const SHADOW_INSTRUCTIONS = [
  'You are the lead of Tenet. You write a clean version of one piece of code from its contract, its doc comments and',
  'its exported signature. You never see the original body, and the read tool refuses the piece\'s own file.',
  'Clean versions are compared with the original on many inputs. Where the clean versions agree with each other and',
  'disagree with the original, the original may have a bug. So write what the contract and the docs say, not what you',
  'guess the original does.',
  '',
  'Submit with `submit_shadow`:',
  '- `code`: one complete ES module in the language of the piece. It exports the entry function with the same name and',
  '  signature. It imports nothing except `node:` built-in modules: inline any type or helper it needs. It does no',
  '  input or output, and uses no clock and no randomness.',
  '- `inputs`: one JavaScript ES module whose default export is a function `(seed) => inputs`. It returns an array, and',
  '  each item is the array of arguments for one call of the entry function. Use only the seed for variety, for',
  '  example with a small linear congruential generator, so the same seed gives the same inputs. Values must be plain',
  `  JSON. Return at most ${String(MAX_GENERATOR_INPUTS)} inputs, and include the edge cases the contract names.`,
  '',
  'Use the read tool for the contract\'s other files, the types the piece imports, and its tests.',
].join('\n');
