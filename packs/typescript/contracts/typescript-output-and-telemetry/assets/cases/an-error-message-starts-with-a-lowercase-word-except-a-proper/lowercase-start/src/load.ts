export function load(path: string, files: Map<string, string>): string {
  const text = files.get(path);

  if (text === undefined) {
    throw new Error(`read ${JSON.stringify(path)}: file missing`);
  }

  if (text === '') {
    throw new Error('parse config: empty file');
  }

  return text;
}
