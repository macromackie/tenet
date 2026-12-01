/** Find each module of a FastAPI resource folder, a folder that holds a `router.py`, that is not one of the resource modules. */
import path from 'node:path';
import { isTestPath, listSourceFiles, runScopeCheck } from './lib/index.mjs';

const ALLOWED = new Set(['__init__.py', 'queries.py', 'router.py', 'schemas.py', 'service.py']);

await runScopeCheck({
  inspect: async ({ scope }) => {
    const files = (await listSourceFiles({ scope })).filter((file) => !isTestPath({ file }));
    const resources = new Set(files.filter((file) => path.posix.basename(file) === 'router.py').map((file) => path.posix.dirname(file)));

    return files
      .filter((file) => resources.has(path.posix.dirname(file)) && !ALLOWED.has(path.posix.basename(file)))
      .map((file) => ({ column: 1, label: `\`${path.posix.basename(file)}\` is not a resource module; a resource folder holds only router.py, schemas.py, queries.py and service.py`, line: 1, path: file }));
  },
});
