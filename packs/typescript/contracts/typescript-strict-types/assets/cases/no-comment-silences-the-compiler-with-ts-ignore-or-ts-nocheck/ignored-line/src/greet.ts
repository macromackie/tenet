function greet(name: string): string {
  return `hello ${name}`;
}

// @ts-ignore
export const greeting = greet(42);
