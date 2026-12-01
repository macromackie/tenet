/** Tarjan's walk over the import graph of the pieces, which closes every cycle as one component. */

/** Input of the walk. `pieceImports` maps each piece path to the piece paths it imports. */
type ImportWalkInput = { readonly pieceImports: ReadonlyMap<string, readonly string[]> };

/** Input of `orderPaths`. */
type OrderPathsInput = { readonly roots: readonly string[] };

type VisitNodeInput = { readonly node: string };

type ReduceLowInput = { readonly node: string; readonly to: number };

/** Input of `#enterNode`: the node of the walk it visits, as for `#visitNode`. */
type EnterNodeInput = VisitNodeInput;

/** Input of `#closeComponent`: the node of the walk it visits, as for `#visitNode`. */
type CloseComponentInput = VisitNodeInput;

/**
 * A component is closed only after every component it imports, so leaves close first. The members of a component
 * are sorted by path, so a cycle is always broken the same way.
 */
export class ImportWalk {
  readonly #closedPaths: string[] = [];
  readonly #lowNumbers = new Map<string, number>();
  readonly #nodeNumbers = new Map<string, number>();
  readonly #pieceImports: ReadonlyMap<string, readonly string[]>;
  readonly #stackedPaths = new Set<string>();
  readonly #stack: string[] = [];

  constructor({ pieceImports }: ImportWalkInput) {
    this.#pieceImports = pieceImports;
  }

  /** Walks from each root in the given order, and returns every visited path, leaves first. */
  orderPaths({ roots }: OrderPathsInput): readonly string[] {
    for (const node of roots) {
      if (!this.#nodeNumbers.has(node)) {
        this.#visitNode({ node });
      }
    }

    return [...this.#closedPaths];
  }

  #enterNode({ node }: EnterNodeInput): number {
    const order = this.#nodeNumbers.size;

    this.#nodeNumbers.set(node, order);
    this.#lowNumbers.set(node, order);
    this.#stack.push(node);
    this.#stackedPaths.add(node);

    return order;
  }

  #reduceLow({ node, to }: ReduceLowInput): void {
    const current = this.#lowNumbers.get(node) ?? to;
    const lowest = Math.min(current, to);

    this.#lowNumbers.set(node, lowest);
  }

  #closeComponent({ node }: CloseComponentInput): void {
    const start = this.#stack.lastIndexOf(node);
    const members = this.#stack.splice(start);

    for (const member of members) {
      this.#stackedPaths.delete(member);
    }

    const sorted = members.toSorted();

    this.#closedPaths.push(...sorted);
  }

  #visitNode({ node }: VisitNodeInput): void {
    const order = this.#enterNode({ node });

    for (const next of this.#pieceImports.get(node) ?? []) {
      if (!this.#nodeNumbers.has(next)) {
        this.#visitNode({ node: next });

        const low = this.#lowNumbers.get(next) ?? order;

        this.#reduceLow({ node, to: low });
      } else if (this.#stackedPaths.has(next)) {
        const found = this.#nodeNumbers.get(next) ?? order;

        this.#reduceLow({ node, to: found });
      }
    }

    if (this.#lowNumbers.get(node) === order) {
      this.#closeComponent({ node });
    }
  }
}
