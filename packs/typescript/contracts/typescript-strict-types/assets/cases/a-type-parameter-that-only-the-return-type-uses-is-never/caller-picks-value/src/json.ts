export function parseJson<Value>(text: string): Value {
  return JSON.parse(text);
}
