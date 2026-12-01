/** The schemas of the lines the compare harness prints. */

import { Schema } from 'effect';

const OptionalOutput = Schema.OptionFromNullOr(Schema.String);
const Outputs = Schema.Array(OptionalOutput);

/** One input and each module's output on it: the original first, then each clean version, none for one that did not load. */
export const InputLine = Schema.Struct({ input: Schema.String, outputs: Outputs });

/** One input and each module's output on it. */
export type InputLine = typeof InputLine.Type;

const Loaded = Schema.Array(Schema.Boolean);
const DoneFlag = Schema.Literal(true);
const OriginalError = Schema.OptionFromNullOr(Schema.String);

/** The last line: how many inputs ran, which clean versions loaded, and why the original did not load, if it did not. */
export const DoneLine = Schema.Struct({ done: DoneFlag, inputs: Schema.Int, loaded: Loaded, original: OriginalError });

/** The last line of the harness. */
export type DoneLine = typeof DoneLine.Type;

/** Any line the harness prints after its prefix. */
export const HarnessLine = Schema.Union([DoneLine, InputLine]);
