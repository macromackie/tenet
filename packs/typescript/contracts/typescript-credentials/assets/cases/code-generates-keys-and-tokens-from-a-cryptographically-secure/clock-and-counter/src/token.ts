let counter = 0;

export function newToken(): string {
  counter += 1;

  return `${Date.now().toString(36)}${counter.toString(36)}`;
}
