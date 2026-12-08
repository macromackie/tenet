/** The recording format: `{ "model", "turns": [{ "text", "calls": [{ "tool", "arguments" }] }] }`. */
import { Schema } from 'effect';

const RecordedCall = Schema.Struct({ arguments: Schema.JsonObject, tool: Schema.String });
const RecordedCalls = Schema.Array(RecordedCall);
const OptionalCalls = Schema.OptionFromOptionalKey(RecordedCalls);
const OptionalText = Schema.OptionFromOptionalKey(Schema.String);
const RecordedTurn = Schema.Struct({ calls: OptionalCalls, text: OptionalText });
const RecordedTurns = Schema.Array(RecordedTurn);
const Recording = Schema.Struct({ model: Schema.String, turns: RecordedTurns });
const RecordingJson = Schema.fromJsonString(Recording);

/** One tool call of a recorded turn. */
type RecordedCall = typeof RecordedCall.Type;

/** One recorded assistant turn. `text` and `calls` may be left out. */
export type RecordedTurn = typeof RecordedTurn.Type;

/** The recording of one conversation's job. */
export type Recording = typeof Recording.Type;

/** Decodes a recording file's text. Unknown fields fail the decode. */
export const decodeRecording = Schema.decodeUnknownOption(RecordingJson, { onExcessProperty: 'error' });
