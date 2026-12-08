/** A pi-ai model registry that never reads a key from the environment or from files. */
import { type AuthContext, createModels, type MutableModels } from '@earendil-works/pi-ai';

/** The environment the registry sees: empty. */
const NO_VARIABLES: ReadonlyMap<string, string> = new Map();

const readNoVariable: AuthContext['env'] = async (name) => {
  const value = NO_VARIABLES.get(name);

  return await Promise.resolve(value);
};

const findNoFile: AuthContext['fileExists'] = async () => await Promise.resolve(false);

/** Creates an empty registry whose providers get their key only from the caller. */
export function createSealedModels(): MutableModels {
  const authContext: AuthContext = { env: readNoVariable, fileExists: findNoFile };

  return createModels({ authContext });
}
