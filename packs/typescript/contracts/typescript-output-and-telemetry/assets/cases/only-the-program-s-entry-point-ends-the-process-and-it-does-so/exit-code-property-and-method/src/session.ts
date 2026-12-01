export class Session {
  open = true;

  exit(): void {
    this.open = false;
  }
}
