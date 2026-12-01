/** Find each default export: `export default`, or `default` named in an export list. */
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

/** Files that a framework loads by their default export: Next.js app routes and Storybook stories. */
const DEFAULT_LOADED = /(?:^|\/)app\/(?:.+\/)?(?:default|error|global-error|layout|loading|not-found|page|route|template)\.[cm]?[jt]sx?$|\.stories\.[jt]sx?$/u;

/**
 * The default exports of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];
  let inList = false;

  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1]?.value;

    if (token.value === 'export' && previous !== '.' && tokens[index + 1]?.value === 'default') {
      violations.push({ label: '`export default` gives the value no name; export it by its name', offset: token.start });
    }

    if (token.value === '{') {
      inList = previous === 'export' || (previous === 'type' && tokens[index - 2]?.value === 'export');
    } else if (token.value === '}') {
      inList = false;
    }

    const exportsDefault = previous === 'as' || tokens[index + 1]?.value !== 'as';

    if (inList && token.value === 'default' && exportsDefault) {
      violations.push({ label: 'this export list exports `default`; export the value by its name', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) || DEFAULT_LOADED.test(file) });
