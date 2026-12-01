import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { label } from './label.ts';

export const User = z.object({ name: z.string().default(label(readFileSync('name.txt', 'utf-8'))) });
