export function log(message: string, fields: Record<string, unknown>): void {
  process.stderr.write(`${JSON.stringify({ message, ...fields })}\n`);
}
