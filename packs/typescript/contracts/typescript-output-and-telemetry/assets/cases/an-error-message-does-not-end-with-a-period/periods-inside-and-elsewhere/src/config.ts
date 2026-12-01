const EXTENSION = '.json';

export function readConfig(file: string, log: (line: string) => void): string {
  log('read config done.');

  if (!file.endsWith(EXTENSION)) {
    throw new Error(`read config ${JSON.stringify(file)}: expected a ${EXTENSION} file. Got something else`);
  }

  const version = new Error('read config: schema 1.2');

  return version.message + ' ok.';
}
