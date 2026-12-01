import { runTool } from './run-tool.mts';

/**
 * The names of the sandbox containers whose command runs in the project at `root`, running or stopped. Another run on
 * the same Docker, such as another test's, has containers of its own, and they are left out.
 */
export async function listContainersAt(root: string): Promise<readonly string[]> {
  const listed = await runTool({ commandArguments: ['ps', '--all', '--quiet', '--filter', 'label=tenet.view'], file: 'docker' });
  const ids = listed.stdout.split('\n').filter((id) => id.length > 0);

  if (ids.length === 0) {
    return [];
  }

  // A container that ends between the two commands is missing from the second one, which is the answer for it.
  const inspected = await runTool({ commandArguments: ['inspect', '--format', '{{.Name}}\t{{.Config.WorkingDir}}', ...ids], file: 'docker' });
  const rows = inspected.stdout.split('\n').map((row) => row.split('\t'));
  const here = rows.filter(([, folder]) => folder === root);

  return here.map(([name]) => String(name));
}
