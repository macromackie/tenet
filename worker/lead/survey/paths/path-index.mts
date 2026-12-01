/** An index of the project's files, so a path a model names can be found without knowing any language. */

/**
 * The project's files, its folders, and each file under every name it has without one or more trailing extensions.
 * `src/money/round.ts` is also found as `src/money/round`, so an import written without its extension resolves.
 */
export type PathIndex = {
  readonly files: ReadonlySet<string>;
  readonly folders: ReadonlyMap<string, readonly string[]>;
  readonly stems: ReadonlyMap<string, readonly string[]>;
};

/** Input of `buildPathIndex`. */
type BuildPathIndexInput = { readonly files: readonly string[] };

type ReadNamesInput = { readonly path: string };

type GroupFilesInput = { readonly files: readonly string[]; readonly names: 'folders' | 'stems' };

type ReadKeysInput = ReadNamesInput & Pick<GroupFilesInput, 'names'>;

/** Input of `readFolders`: one path of the index. */
type ReadFoldersInput = ReadNamesInput;

/** Every folder that holds the file, from the nearest up. The root is not listed. */
function readFolders({ path }: ReadFoldersInput): readonly string[] {
  const parts = path.split('/');
  const cuts = [...parts.keys()].slice(1);
  const folders = cuts.map((cut) => parts.slice(0, cut).join('/'));

  return folders.toReversed();
}

/** Input of `readStems`: one path of the index. */
type ReadStemsInput = ReadNamesInput;

/** Every name of the file with one or more trailing extensions removed. A leading dot starts no extension. */
function readStems({ path }: ReadStemsInput): readonly string[] {
  const slash = path.lastIndexOf('/');
  const folder = path.slice(0, slash + 1);
  const base = path.slice(slash + 1);
  const parts = base.split('.');
  const cuts = [...parts.keys()].slice(1);
  const stems = cuts.map((cut) => `${folder}${parts.slice(0, cut).join('.')}`);

  return stems.filter((stem) => !stem.endsWith('/') && stem !== '');
}

function readKeys({ names, path }: ReadKeysInput): readonly string[] {
  if (names === 'folders') {
    return readFolders({ path });
  }

  return readStems({ path });
}

/** Maps each name to the files that have it. */
function groupFiles({ files, names }: GroupFilesInput): ReadonlyMap<string, readonly string[]> {
  const pairs = files.flatMap((path) => {
    const keys = readKeys({ names, path });

    return keys.map((key) => ({ key, path }));
  });

  const keyedPairs = Map.groupBy(pairs, (pair) => pair.key);

  const entries = [...keyedPairs].map(([key, list]): readonly [string, readonly string[]] => {
    const paths = list.map((pair) => pair.path);

    return [key, paths];
  });

  return new Map(entries);
}

/** Builds the index. */
export function buildPathIndex({ files }: BuildPathIndexInput): PathIndex {
  const folders = groupFiles({ files, names: 'folders' });
  const stems = groupFiles({ files, names: 'stems' });

  return { files: new Set(files), folders, stems };
}
