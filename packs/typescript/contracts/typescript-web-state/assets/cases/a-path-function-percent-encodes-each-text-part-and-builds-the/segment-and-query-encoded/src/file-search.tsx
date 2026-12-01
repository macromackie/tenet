import { fileSearch } from './files-paths';

export async function searchFiles(folder: string, term: string): Promise<unknown> {
  const response = await fetch(fileSearch({ folder, term }));

  return response.json();
}
