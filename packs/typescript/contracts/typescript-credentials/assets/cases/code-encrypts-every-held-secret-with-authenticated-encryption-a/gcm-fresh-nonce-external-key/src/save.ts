import { seal } from './seal.ts';

export const rows: Record<string, unknown>[] = [];

export function saveSecret(id: string, plain: string): void {
  rows.push({ id, ...seal(plain, Buffer.from(process.env.SECRETS_KEY ?? '', 'base64')) });
}
