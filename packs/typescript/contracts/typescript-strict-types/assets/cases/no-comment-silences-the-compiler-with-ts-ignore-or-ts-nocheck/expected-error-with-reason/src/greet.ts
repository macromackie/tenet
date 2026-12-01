function greet(name: string): string {
  return `hello ${name}`;
}

// Never reach for @ts-ignore here.
// @ts-expect-error The fixture passes a number on purpose.
export const greeting = greet(42);
export const advice = '// @ts-ignore is banned';
