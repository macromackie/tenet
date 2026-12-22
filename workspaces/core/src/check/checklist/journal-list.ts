import { HashMap, Option } from "effect";

// Journal commits read the length and the new tail by index. Keep each prefix immutable
// even when a preview, rejected transaction or retry branches from an older document.
const width = 64;
type Pages<T> = HashMap.HashMap<number, readonly T[]>;

function page<T>(pages: Pages<T>, index: number) {
  return Option.getOrUndefined(HashMap.get(pages, Math.floor(index / width))) ?? [];
}

function position(key: string | symbol, length: number) {
  if (typeof key !== "string") return;
  const i = Number(key);
  if (Number.isInteger(i) && i >= 0 && i < length && String(i) === key) return i;
  return;
}

function view<T>(pages: Pages<T>, length: number): readonly T[] {
  const target: T[] = [];
  function materialize(target: T[]) {
    if (!target.length) {
      for (let i = 0; i < length; i += width) target.push(...page(pages, i));
      Object.freeze(target);
    }
    return target;
  }
  return new Proxy(target, {
    get(array, key, receiver) {
      if (key === "length") return length;
      const i = position(key, length);
      if (i !== undefined) return page(pages, i)[i % width];
      return Reflect.get(array, key, receiver);
    },
    has(array, key) {
      return position(key, length) !== undefined || key in array;
    },
    ownKeys: (array) => Reflect.ownKeys(materialize(array)),
    getOwnPropertyDescriptor: (array, key) =>
      Reflect.getOwnPropertyDescriptor(materialize(array), key),
    preventExtensions: (array) => Reflect.preventExtensions(materialize(array)),
    defineProperty: (array, key, desc) => Reflect.defineProperty(materialize(array), key, desc),
    deleteProperty: () => false,
    set: () => false,
  });
}

export function journalList<T>(key?: (item: T) => string) {
  type Index = { pages: Pages<T>; positions: HashMap.HashMap<string, number> };
  const indexes = new WeakMap<readonly T[], Index>();
  function remember(index: Index, item: T, i: number) {
    if (!key) return;
    const id = key(item);
    if (!HashMap.has(index.positions, id)) index.positions = HashMap.set(index.positions, id, i);
  }
  function indexOf(items: readonly T[]) {
    return indexes.getOrInsertComputed(items, () => {
      const index: Index = { pages: HashMap.empty(), positions: HashMap.empty() };
      for (let i = 0; i < items.length; i += width)
        index.pages = HashMap.set(index.pages, i / width, items.slice(i, i + width));
      if (key) items.forEach((item, i) => remember(index, item, i));
      return index;
    });
  }
  function append(items: readonly T[], item: T) {
    const next = { ...indexOf(items) };
    const i = items.length;
    next.pages = HashMap.set(next.pages, Math.floor(i / width), [...page(next.pages, i), item]);
    remember(next, item, i);
    const result = i < width ? Object.freeze(page(next.pages, i)) : view(next.pages, i + 1);
    indexes.set(result, next);
    return result;
  }
  function find(items: readonly T[], id: string) {
    const i = Option.getOrUndefined(HashMap.get(indexOf(items).positions, id));
    return i === undefined ? undefined : items[i];
  }
  function select(items: readonly T[], ids: readonly string[]) {
    const { positions } = indexOf(items);
    if (HashMap.size(positions) !== items.length) return;
    const picked = new Set<number>();
    for (const id of ids) {
      const i = Option.getOrUndefined(HashMap.get(positions, id));
      if (i !== undefined) picked.add(i);
    }
    return [...picked].sort((a, b) => a - b).flatMap((i) => items[i] ?? []);
  }
  return { append, find, select };
}
