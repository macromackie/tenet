export function resolveRequest({ directory, strict }: { directory: string; strict: boolean }): string {
  const response = { req: directory };

  return strict ? response.req : directory;
}
