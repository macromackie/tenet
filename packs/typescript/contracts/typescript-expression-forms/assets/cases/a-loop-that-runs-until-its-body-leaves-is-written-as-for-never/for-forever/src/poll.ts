export function poll(read: () => string | undefined): string {
  for (;;) {
    const value = read();

    if (value !== undefined) {
      return value;
    }
  }
}
