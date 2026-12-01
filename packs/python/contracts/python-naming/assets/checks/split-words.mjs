/** Split a name into its lower-case words: `snake_case` on underscores, `CamelCase` at each capital. */

/**
 * Tell whether a name is a dunder, such as `__init__`.
 * @param {{ name: string }} input
 * @returns {boolean}
 */
export function isDunder({ name }) {
  return name.length > 4 && name.startsWith('__') && name.endsWith('__');
}

/**
 * The words of a name, lower case, without empty parts.
 * @param {{ name: string }} input
 * @returns {readonly string[]}
 */
export function splitWords({ name }) {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/gu, '$1_$2')
    .replaceAll(/([A-Z]+)([A-Z][a-z])/gu, '$1_$2')
    .split('_')
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}
