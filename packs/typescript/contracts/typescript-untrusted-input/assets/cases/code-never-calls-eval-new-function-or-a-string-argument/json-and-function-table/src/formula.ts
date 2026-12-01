const OPERATIONS: Record<string, (left: number, right: number) => number> = {
  add: (left, right) => left + right,
  multiply: (left, right) => left * right,
};

export function calculate(name: string, left: number, right: number): number {
  const operation = OPERATIONS[name];

  if (operation === undefined) {
    throw new Error(`unknown operation ${JSON.stringify(name)}`);
  }

  return operation(left, right);
}

export function refreshLater(refresh: () => void): void {
  setTimeout(refresh, 100);
}
