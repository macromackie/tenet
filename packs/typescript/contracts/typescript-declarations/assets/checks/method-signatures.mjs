/** Find each member of an interface or object type that is written `name(...)` instead of `name: (...) => ...`. */
import { runCheck } from './lib/index.mjs';
import { readAllTokens, skipAngles } from './type-tokens.mjs';

const CONTINUES = new Set(['&', '(', ',', ':', '<', '=', '=>', '?', '|', 'extends', 'keyof']);

/**
 * The method signatures in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { all, partners } = readAllTokens({ source });
  const violations = [];

  for (const [open, brace] of all.entries()) {
    const close = partners.get(open);

    if (brace.value !== '{' || !brace.blank || close === undefined || close < open) {
      continue;
    }

    let header = open - 1;

    while (header >= 0 && all[header]?.blank === true && ![';', '}'].includes(all[header]?.value ?? '')) {
      header -= 1;
    }

    if (all.slice(header + 1, open).some((token) => token.value === 'declare')) {
      continue;
    }

    let at = open + 1;

    while (at < close) {
      const name = all[at];
      const isSeparator = name?.value === ';' || name?.value === ',';

      if (isSeparator) {
        at += 1;
        continue;
      }

      let after = name?.value === '[' ? (partners.get(at) ?? at) + 1 : at + 1;
      let end = at;

      after += all[after]?.value === '?' ? 1 : 0;
      after = all[after]?.value === '<' ? skipAngles({ all, open: after, partners }) : after;

      if (all[after]?.value === '(' && name?.value !== 'new' && name?.value !== '(' && name?.value !== '<') {
        violations.push({ label: `\`${name?.value === '[' ? 'the computed member' : name?.value}\` is a method signature; declare a property with a function type`, offset: name?.start ?? 0 });
      }

      while (end < close) {
        const mate = partners.get(end);
        const next = all[end + 1];

        end = mate !== undefined && mate > end ? mate : end;

        // A comma inside type arguments, such as `Record<string, Line>`, does not end the member.
        if (all[end]?.value === '<') {
          const past = skipAngles({ all, open: end, partners });

          end = past > end ? past - 1 : end;
        }

        if (all[end]?.value === ';' || all[end]?.value === ',') {
          break;
        }

        const lineBreak = next !== undefined && source.text.slice(all[end]?.end ?? 0, next.start).includes('\n');

        if (lineBreak && !CONTINUES.has(all[end]?.value ?? '') && !['|', '&', '=>'].includes(next.value)) {
          end += 1;
          break;
        }

        end += 1;
      }

      at = end + (all[end]?.value === ';' || all[end]?.value === ',' ? 1 : 0);
    }
  }

  return violations;
}

await runCheck({ inspect });
