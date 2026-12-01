import { settings } from './settings.ts';

export function listen(): string {
  return `listening on ${Number(settings.PORT)}`;
}

export function health(): string {
  return `port ${Number(settings.PORT)} is up`;
}
