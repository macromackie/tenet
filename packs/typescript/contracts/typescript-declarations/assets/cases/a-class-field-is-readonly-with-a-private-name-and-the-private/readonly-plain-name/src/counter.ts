export class Counter {
  readonly label = 'hits';

  read(): string {
    return this.label;
  }
}
