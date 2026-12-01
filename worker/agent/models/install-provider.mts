/** Installs a provider whose key comes from the caller, never from the environment. */
import { createProvider, type Model, type MutableModels, type ProviderStreams } from '@earendil-works/pi-ai';

/** Input of `installProvider`. */
type InstallProviderInput = {
  readonly api: ProviderStreams;
  readonly baseUrl: string;
  readonly key: string;
  readonly models: readonly Model<string>[];
  readonly providerId: string;
  readonly registry: MutableModels;
};

/** Installs or replaces the provider `providerId` in `registry`. */
export function installProvider({ api, baseUrl, key, models, providerId, registry }: InstallProviderInput): void {
  const resolved = { auth: { apiKey: key }, source: 'caller' };

  async function resolveKey(): Promise<typeof resolved> {
    return await Promise.resolve(resolved);
  }

  const auth = { apiKey: { name: 'caller key', resolve: resolveKey } };
  const provider = createProvider({ api, auth, baseUrl, id: providerId, models });

  registry.setProvider(provider);
}
