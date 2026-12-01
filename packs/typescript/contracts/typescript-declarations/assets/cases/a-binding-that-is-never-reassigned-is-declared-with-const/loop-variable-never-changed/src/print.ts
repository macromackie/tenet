export function print(lines: readonly string[]): void {
  for (let line of lines) {
    process.stdout.write(`${line}\n`);
  }
}
