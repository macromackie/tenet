import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Schema } from 'effect';
import { z } from 'zod';
import { SETTINGS } from '#settings';
import { readPrice } from '../price.ts';
import { TAX } from './tax.ts';

export const REPORT = [readFile, path, Schema, z, SETTINGS, readPrice, TAX];
