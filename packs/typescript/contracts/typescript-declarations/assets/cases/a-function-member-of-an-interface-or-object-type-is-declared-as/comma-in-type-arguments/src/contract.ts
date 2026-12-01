export type MakeContractInput = Readonly<{
  checks: Readonly<Record<string, readonly (readonly string[])[]>>;
  run: (name: string) => void;
}>;
