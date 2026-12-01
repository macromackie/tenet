export class Counter {
  #hits = 0;

  hit(): void {
    this.#hits += 1;
  }
}
