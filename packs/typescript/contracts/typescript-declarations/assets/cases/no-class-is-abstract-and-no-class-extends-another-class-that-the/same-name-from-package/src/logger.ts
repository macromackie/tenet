export class Logger {
  write(line: string): void {
    process.stdout.write(`${line}\n`);
  }
}
