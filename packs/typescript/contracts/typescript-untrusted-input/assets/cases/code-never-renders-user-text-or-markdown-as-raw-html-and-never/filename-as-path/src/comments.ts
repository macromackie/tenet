import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function storeAttachment(file: { readonly bytes: Uint8Array; readonly name: string }): Promise<void> {
  await writeFile(join('/var/app/uploads', file.name), file.bytes);
}
