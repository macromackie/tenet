import { Result } from 'effect';
import { settle } from 'tenet/cases';
import { runTool, type ToolRun } from './run-tool.mts';

/** Input of `hasImage`: a Docker image name. */
type HasImageInput = Readonly<{ image: string }>;

const IMAGE_PROBES = new Map<string, Promise<boolean>>();

async function isImagePresent(image: string): Promise<boolean> {
  async function inspectImage(): Promise<ToolRun> {
    return await runTool({ commandArguments: ['image', 'inspect', image], file: 'docker' });
  }

  const found = await settle({ run: inspectImage });

  return Result.isSuccess(found) && found.success.code === 0;
}

/** Whether Docker runs here and has the image, memoized per process so tests do not re-spawn `docker image inspect`. */
export async function hasImage({ image }: HasImageInput): Promise<boolean> {
  const cached = IMAGE_PROBES.get(image);

  if (cached !== undefined) {
    return await cached;
  }

  const probe = isImagePresent(image);

  IMAGE_PROBES.set(image, probe);

  return await probe;
}
