export class Account {
  constructor(private readonly id: string) {}

  describe(): string {
    return this.id;
  }
}
