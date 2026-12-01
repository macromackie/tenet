export class Counter {
  #count = 0;

  increment(): number {
    this.#count += 1;

    return this.#count;
  }

  read(): number {
    return this.#count;
  }
}
