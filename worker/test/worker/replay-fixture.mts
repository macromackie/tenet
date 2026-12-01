/** Laying out a recorded live run for replay: its project files and its agent recordings, in a temp folder. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { Effect, Result, Schema } from 'effect';
import { type ReadFixtureInput, readFixture } from './read-fixture.mts';

/** An address nothing listens on, so any request that tried the network would fail the job. */
export const DEAD = 'http://127.0.0.1:9';

/** The live runs' models. Replay serves every turn from the recordings, so the names only label the costs. */
export const MODELS = { examiner: 'google/gemini-3.8-flash', keeper: 'deepseek/deepseek-v4.1-flash-1017', lead: 'deepseek/deepseek-v4.1-flash-1017' } as const;

/** Files are written one after another. */
const WRITE_CONCURRENCY = 1;

const Files = Schema.Record(Schema.String, Schema.Unknown);
const decodeFiles = Schema.decodeUnknownResult(Files, { onExcessProperty: 'error' });

/** A fixture file's content as text: a string as it is, and JSON as its text. */
function convertText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }

  return JSON.stringify(content);
}

/** Input of `writeFixtureFiles`. The fixture file `name` holds file contents by path relative to `root`. */
type WriteFixtureFilesInput = ReadFixtureInput & { readonly root: string };

/** Writes every file the fixture file holds, creating its folder. */
async function writeFixtureFiles({ fixture, name, root }: WriteFixtureFilesInput): Promise<void> {
  const files = await readFixture({ fixture, name });
  const decoded = decodeFiles(files);
  const named = Result.getOrThrow(decoded);
  const entries = Object.entries(named);

  async function writeOne([path, content]: readonly [string, unknown]): Promise<void> {
    const full = join(root, path);
    const folder = dirname(full);
    const text = convertText(content);

    await mkdir(folder, { recursive: true });
    await writeFile(full, text);
  }

  const writing = Effect.forEach(entries, (entry) => Effect.promise(async () => await writeOne(entry)), { concurrency: WRITE_CONCURRENCY });

  await Effect.runPromise(writing);
}

/** Input of `openReplay`. `fixture` holds `project.json` and `recordings.json`. */
export type OpenReplayInput = { readonly context: TestContext; readonly fixture: string };

/** The project and the replay folder, in a temp folder removed when the test ends. */
export async function openReplay({ context, fixture }: OpenReplayInput): Promise<{ readonly project: string; readonly replay: string }> {
  const system = tmpdir();
  const temp = join(system, 'tenet-replay-');
  const base = await mkdtemp(temp);
  const project = join(base, 'project');
  const replay = join(base, 'record');

  context.after(async () => {
    await rm(base, { force: true, recursive: true });
  });
  await writeFixtureFiles({ fixture, name: 'project.json', root: project });
  await writeFixtureFiles({ fixture, name: 'recordings.json', root: replay });

  return { project, replay };
}
