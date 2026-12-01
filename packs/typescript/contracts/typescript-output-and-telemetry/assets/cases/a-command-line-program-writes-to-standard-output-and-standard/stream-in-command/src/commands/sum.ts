import { print } from '../output.ts';

export function sum(values: readonly number[]): void {
  if (values.length === 0) {
    process.stderr.write('nothing to add\n');
  }

  print(String(values.reduce((total, value) => total + value, 0)));
}
