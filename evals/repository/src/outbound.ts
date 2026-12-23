import { config } from "./config.ts";

const TIME_LIMIT = 10_000;

/** One request to another company's service. Throws unless the answer is a success, so no caller has to check. */
export async function callService(
  service: keyof typeof config.services,
  path: string,
  init: { method: string; headers?: Record<string, string>; body?: string | Blob },
): Promise<Response> {
  const { url, token } = config.services[service];
  const response = await fetch(url + path, {
    ...init,
    headers: { ...init.headers, authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIME_LIMIT),
  });
  if (!response.ok) throw new Error(`${service} answered ${response.status}: ${await response.text()}`);
  return response;
}
