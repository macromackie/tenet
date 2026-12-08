import { readlink } from 'node:fs/promises';
import { pid } from 'node:process';
import { Result } from 'effect';
import { settle } from '../settle.mts';

/** Every view folder's name starts with this, then the owner's process namespace and process id. */
export const VIEW_PREFIX = 'tenet-view-';

/** The process namespace of a machine without `/proc`, where every process shares one. */
const HOST_NAMESPACE = 'host';

/** The process that owns a view: the id of its process namespace and its process id, both as written in the name. */
export type ViewOwner = Readonly<{ namespace: string; pid: string }>;

/** Reads the inode number out of a namespace link such as `pid:[4026531836]`. */
async function readNamespaceLink(): Promise<string> {
  return await readlink('/proc/self/ns/pid');
}

async function readNamespace(): Promise<string> {
  const link = await settle({ run: readNamespaceLink });
  const digits = Result.map(link, (text) => text.replaceAll(/\D/gv, ''));

  return Result.getOrElse(digits, () => HOST_NAMESPACE);
}

/**
 * The owner of the views this process makes. A view's name carries it, so a later run can tell a view whose process
 * has died from one that is still in use, and it never judges a process of another process namespace.
 */
export async function readViewOwner(): Promise<ViewOwner> {
  const namespace = await readNamespace();

  return { namespace, pid: String(pid) };
}
