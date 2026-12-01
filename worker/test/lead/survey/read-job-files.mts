/** Reads the files a survey message lists for its job. */

/** Input of `readJobFiles`. */
export type ReadJobFilesInput = { readonly message: string };

const FILES_LINE = 'Files of this job: ';

/** The files a survey message lists for its job. */
export function readJobFiles({ message }: ReadJobFilesInput): readonly string[] {
  const line = message.split('\n').find((text) => text.startsWith(FILES_LINE)) ?? FILES_LINE;

  return line.slice(FILES_LINE.length).split(', ').filter((path) => path !== '');
}
