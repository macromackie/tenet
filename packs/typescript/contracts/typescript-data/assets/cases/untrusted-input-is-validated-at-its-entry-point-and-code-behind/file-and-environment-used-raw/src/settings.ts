import { readFileSync } from 'node:fs';
import process from 'node:process';

export type Settings = { retries: number; url: string };

export function load(path: string): Settings {
  return JSON.parse(readFileSync(path, 'utf-8')) as Settings;
}

export function port(): number {
  return process.env.PORT as unknown as number;
}
