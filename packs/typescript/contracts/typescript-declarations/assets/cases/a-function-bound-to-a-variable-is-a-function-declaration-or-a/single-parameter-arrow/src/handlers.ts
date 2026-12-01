const identity = value => value;

export function run(): number {
  return identity(1);
}
