export function parseConfig(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error: unknown) {
    // A broken config falls back to the defaults.
  }

  return {};
}
