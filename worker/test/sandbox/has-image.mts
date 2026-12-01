import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { runTool, type ToolRun } from './run-tool.mts';

/** Input of `hasImage`: a Docker image name. */
export type HasImageInput = Readonly<{ image: string }>;

/** Whether Docker runs here and has the image, which the container backend tests need. */
export async function hasImage({ image }: HasImageInput): Promise<boolean> {
  async function inspectImage(): Promise<ToolRun> {
    return await runTool({ commandArguments: ['image', 'inspect', image], file: 'docker' });
  }

  const found = await settle({ run: inspectImage });

  return Result.isSuccess(found) && found.success.code === 0;
}
