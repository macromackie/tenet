import type { AppSettings } from './config/index.ts';

export const listen = (given: AppSettings): string => `listening on ${given.port}`;
