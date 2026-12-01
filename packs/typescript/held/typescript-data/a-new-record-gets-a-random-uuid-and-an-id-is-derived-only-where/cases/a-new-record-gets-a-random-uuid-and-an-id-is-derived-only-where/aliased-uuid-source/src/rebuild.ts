import { createHash } from 'node:crypto';

export function projectionId(sourceKey: string): string {
  return createHash('sha256').update(sourceKey).digest('hex');
}

export function rebuildProjection(sourceKeys: readonly string[]): string[] {
  return sourceKeys.map(projectionId);
}
