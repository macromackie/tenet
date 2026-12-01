import { Logger } from 'pino-lite';

export class Audit extends Logger {
  record(event: string): void {
    this.write(event);
  }
}
