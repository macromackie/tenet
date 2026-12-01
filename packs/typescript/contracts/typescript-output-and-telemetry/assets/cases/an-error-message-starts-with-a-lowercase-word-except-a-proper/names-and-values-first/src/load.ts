export async function load(path: string, fetchText: (path: string) => Promise<string>, tag: string): Promise<string> {
  if (path === '') {
    throw new Error('readFile: empty path');
  }

  if (path.startsWith('git:')) {
    throw new Error('GitHub paths are not supported here');
  }

  if (tag === '') {
    throw new Error(`${JSON.stringify(path)} has no tag`);
  }

  return fetchText(path);
}
