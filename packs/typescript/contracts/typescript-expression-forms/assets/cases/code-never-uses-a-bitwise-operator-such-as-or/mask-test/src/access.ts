const WRITE = 2;

export function canWrite(permissions: number): boolean {
  return (permissions & WRITE) !== 0;
}
