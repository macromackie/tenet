export function parseConfig(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error('the config is not JSON', { cause: error });
  }
}
