import { hashBytes } from './hash-bytes.mts';

/** Input of a set hash: each path, written with `/`, mapped to its hash. */
type HashSetInput = Readonly<{ hashes: ReadonlyMap<string, string> }>;

/** Hash a set of hashed files: the hash of the lines `path NUL hash LF`, sorted by the bytes of the path. */
export function hashSet({ hashes }: HashSetInput): string {
  const encoded = [...hashes.keys()].map((path) => Buffer.from(path));
  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  const sorted = encoded.toSorted((left, right) => Buffer.compare(left, right));

  const lines = sorted.map((bytes) => {
    const path = bytes.toString('utf-8');

    return `${path}\0${hashes.get(path) ?? ''}\n`;
  });

  const joined = lines.join('');
  const text = Buffer.from(joined);

  return hashBytes({ bytes: text });
}
