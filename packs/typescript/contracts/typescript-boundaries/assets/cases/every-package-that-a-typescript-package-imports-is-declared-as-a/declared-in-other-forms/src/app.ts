import type { Request } from 'express';
import { z } from 'zod/v4';
import { describe } from 'vitest';
import { shared } from '@acme/shop/shared';
import { clamp } from 'lib/clamp';
import { pad } from '#lib/pad';

export const run = (request: Request) => [z, describe, shared, clamp, pad, request];
