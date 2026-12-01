import { readFile } from 'fs/promises';
import type { Schema } from 'effect';
import { z } from 'zod';
import type { Tax } from './tax.ts';

export type Report = { readonly schema: Schema.Schema<Tax>; readonly read: typeof readFile; readonly zod: typeof z };
