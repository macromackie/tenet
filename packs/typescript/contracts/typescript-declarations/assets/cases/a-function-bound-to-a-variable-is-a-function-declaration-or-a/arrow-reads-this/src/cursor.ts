type Move = 'stay' | 'step';

export class Cursor {
  readonly #limit: number;

  constructor(limit: number) {
    this.#limit = limit;
  }

  findMoves(positions: readonly number[]): readonly Move[] {
    const decide = (position: number): Move => this.#decide(position);

    return positions.map(decide);
  }

  #decide(position: number): Move {
    if (position < this.#limit) {
      return 'step';
    }

    return 'stay';
  }
}
