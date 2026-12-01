export class NotFoundError extends Error {}

export class Bus extends EventTarget {
  announce(name: string): void {
    this.dispatchEvent(new Event(name));
  }
}
