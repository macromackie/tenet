export function poll(read: () => string | undefined): string {
  let value = read();

  do {
    value = read();
  } while (true);

  return value ?? '';
}
