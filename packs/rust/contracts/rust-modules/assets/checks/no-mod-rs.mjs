/** Find each `mod.rs` file under a `src` folder, and each `#[path]` attribute on a module. */
import { findItems, runCheck } from './lib/index.mjs';

const PATH_ARGUMENT = /\bpath\s*=/u;

/**
 * The `mod.rs` file itself, and each module declaration that names its file.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const parts = source.path.split('/');
  const violations = [];

  if (parts.at(-1) === 'mod.rs' && parts.slice(0, -1).includes('src')) {
    violations.push({ label: 'a `mod.rs` file; name it after its module, beside the module folder', offset: 0 });
  }

  for (const item of findItems({ source }).filter((found) => found.kind === 'mod')) {
    for (const attribute of item.attributes) {
      const named = attribute.name === 'path' || (attribute.name === 'cfg_attr' && PATH_ARGUMENT.test(attribute.text));

      if (named) {
        violations.push({ label: `\`#[${attribute.text}]\` names the file of module \`${item.name}\`; place the file where Rust looks for it`, offset: attribute.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
