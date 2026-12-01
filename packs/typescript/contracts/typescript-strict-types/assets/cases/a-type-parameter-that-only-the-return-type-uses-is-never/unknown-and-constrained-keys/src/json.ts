export function parseJson(text: string): unknown {
  return JSON.parse(text);
}

export function readField<Row, Key extends keyof Row>(row: Row, key: Key): Row[Key] {
  return row[key];
}
