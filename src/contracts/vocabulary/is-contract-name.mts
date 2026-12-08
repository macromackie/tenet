/** Validating lower-case kebab contract names. */

/** The longest contract name, in characters. */
const NAME_CHARACTERS = 64;

/** Lower-case kebab contract name pattern. */
const CONTRACT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/v;

/** Input of `isContractName`. */
type IsContractNameInput = Readonly<{ name: string }>;

/** Tells whether `name` is lower-case kebab, `[a-z0-9]+(-[a-z0-9]+)*`, of at most 64 characters. */
export function isContractName({ name }: IsContractNameInput): boolean {
  return name.length <= NAME_CHARACTERS && CONTRACT_NAME_PATTERN.test(name);
}
