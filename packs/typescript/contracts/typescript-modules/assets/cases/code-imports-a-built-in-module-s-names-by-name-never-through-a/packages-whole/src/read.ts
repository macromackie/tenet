import * as Schema from 'effect/Schema';
import { join } from 'node:path';

export const NOTE = Schema.String;
export const NOTE_PATH = join('notes', 'note.md');
