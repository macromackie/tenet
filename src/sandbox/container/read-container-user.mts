import { stat } from 'node:fs/promises';
import { getgid, getuid } from 'node:process';

/** The user and group a check runs as in the container when nobody else fits: `nobody`. */
const NOBODY = 65_534;

/** Input of `readContainerUser`: the project root on the host. */
type ReadContainerUserInput = Readonly<{ project: string }>;

/**
 * Who a check runs as in the container. `uid` and `gid` are the ids, `doesOwnProject` says whether that user owns the
 * project root, which an overlay view needs for the check to write the project's files, and `doesHandCopy` says whether
 * what the worker wrote for the view must first be handed to that user, because the worker runs as root.
 */
export type ContainerUser = Readonly<{ doesHandCopy: boolean; doesOwnProject: boolean; gid: number; uid: number }>;

/**
 * A check never runs as root: it runs as the worker's own user when the worker is not root. When it is, the check runs
 * as the project's owner when that is not root, and as `nobody` otherwise.
 */
export async function readContainerUser({ project }: ReadContainerUserInput): Promise<ContainerUser> {
  // A host without user ids is treated as root, so the check still runs as another user.
  const uid = getuid?.() ?? 0;
  const gid = getgid?.() ?? 0;
  const owner = await stat(project);

  if (uid !== 0) {
    return { doesHandCopy: false, doesOwnProject: owner.uid === uid, gid, uid };
  }

  if (owner.uid !== 0) {
    return { doesHandCopy: true, doesOwnProject: true, gid: owner.gid, uid: owner.uid };
  }

  return { doesHandCopy: true, doesOwnProject: false, gid: NOBODY, uid: NOBODY };
}
