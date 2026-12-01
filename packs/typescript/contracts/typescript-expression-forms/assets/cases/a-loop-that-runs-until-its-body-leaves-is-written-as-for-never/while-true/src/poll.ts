export function poll(read: () => string | undefined): string {
  while (true) {
    const value = read();

    if (value !== undefined) {
      return value;
    }
  }
}
