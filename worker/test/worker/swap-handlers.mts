/**
 * A test-only seam, loaded with `node --import` before the real entry point. It resolves the dispatch table
 * `jobs/handlers.mts` to `fake-handlers.mts`, so the real `worker.mts` runs handlers that throw, wait or misbehave.
 * Production has no flag for this: only a process started with this preload sees the fakes.
 */
import { registerHooks, type ResolveHookSync } from 'node:module';

const FAKE_HANDLERS_URL = new URL('fake-handlers.mts', import.meta.url);
const FAKE_HANDLERS = FAKE_HANDLERS_URL.href;
const REAL_HANDLERS = '/jobs/handlers.mts';

/** Resolves the real dispatch table to the fakes and leaves every other module alone. */
// oxlint-disable-next-line max-params -- Node fixes this hook's three parameters.
const resolve: ResolveHookSync = (specifier, context, nextResolve) => {
  const resolved = nextResolve(specifier, context);

  if (resolved.url.endsWith(REAL_HANDLERS)) {
    return { ...resolved, url: FAKE_HANDLERS };
  }

  return resolved;
};

registerHooks({ resolve });
