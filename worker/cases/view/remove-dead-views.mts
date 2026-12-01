import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { getuid, kill } from 'node:process';
import { Effect, Option, Result, Schema } from 'effect';
import { settle } from '../settle.mts';
import { VIEW_PREFIX, type ViewOwner } from './read-view-owner.mts';
import { runStopCommand } from './run-stop-command.mts';

const NAME = /^tenet-view-(?<namespace>[^\-]+)-(?<pid>\d+)-[^\-]+$/v;
const REMOVE_CONCURRENCY = 4;

/** The file in a view's folder that holds the command that stops what uses the view, such as a container. */
export const STOP_FILE = 'stop.json';

/** Input of `removeDeadViews`: the temporary folder views live in, and the owner of this process's views. */
type RemoveDeadViewsInput = Readonly<{ owner: ViewOwner; temp: string }>;

/** Input of `isDeadView`: a folder's name, and the owner of this process's views. */
type IsDeadViewInput = Readonly<{ name: string; owner: ViewOwner }>;

/** Says whether a failed signal was refused, which means the process exists and another user owns it. */
function isRefused(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EPERM';
}

/** A process is alive while a signal 0 reaches it or is refused. */
function isAlive(pid: number): boolean {
  function sendProbe(): true {
    return kill(pid, 0);
  }

  const sent = Result.try({ catch: isRefused, try: sendProbe });

  return Result.isSuccess(sent) || sent.failure;
}

/** A view is dead when its owner shares this process namespace, is another process, and is gone. */
function isDeadView({ name, owner }: IsDeadViewInput): boolean {
  const groups = NAME.exec(name)?.groups;

  if (groups?.['namespace'] !== owner.namespace || groups['pid'] === undefined || groups['pid'] === owner.pid) {
    return false;
  }

  const pid = Number(groups['pid']);

  return !isAlive(pid);
}

async function listNames(temp: string): Promise<readonly string[]> {
  async function readNames(): Promise<readonly string[]> {
    return await readdir(temp);
  }

  const found = await settle({ run: readNames });

  return Result.getOrElse(found, () => []);
}

/** A stop command as a view records it: a list of words, as JSON. */
const StopCommand = Schema.Array(Schema.String);
const StopText = Schema.fromJsonString(StopCommand);
const decodeStopText = Schema.decodeUnknownOption(StopText, { onExcessProperty: 'error' });

/**
 * The stop command a dead worker recorded in its view. Only a file this process's user wrote is read, so a view of
 * another user never makes this process run a command. A view without one has none.
 */
async function readStopCommand(path: string): Promise<readonly string[]> {
  const file = join(path, STOP_FILE);
  const info = await stat(file);
  const uid = getuid?.() ?? 0;

  if (info.uid !== uid) {
    return [];
  }

  const text = await readFile(file, 'utf-8');
  const decoded = decodeStopText(text);

  return Option.getOrElse(decoded, () => []);
}

/** Stop what still uses a dead worker's view, such as its container, then remove the view. */
async function removeView(path: string): Promise<void> {
  async function readStop(): Promise<readonly string[]> {
    return await readStopCommand(path);
  }

  async function stopAndRemove(): Promise<void> {
    const found = await settle({ run: readStop });
    const stop = Result.getOrElse(found, () => []);

    await runStopCommand(stop);
    await rm(path, { force: true, recursive: true });
  }

  await settle({ run: stopAndRemove });
}

/**
 * Remove the views that killed runs left in the temporary folder, and only those: a view whose owner is still alive,
 * belongs to another process namespace or has a name this version does not write is left alone. A view that cannot be
 * removed, such as one another user made, stays.
 */
export async function removeDeadViews({ owner, temp }: RemoveDeadViewsInput): Promise<void> {
  const names = await listNames(temp);
  const dead = names.filter((name) => name.startsWith(VIEW_PREFIX) && isDeadView({ name, owner }));
  const paths = dead.map((name) => join(temp, name));

  const removing = Effect.forEach(paths, (path) => Effect.promise(async () => await removeView(path)), {
    concurrency: REMOVE_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(removing);
}
