/** Stamping `pack: <name>@<version>` into a contract document's frontmatter. */

/** Input of `addPackKey`. */
type AddPackKeyInput = { readonly document: string; readonly pack: string };

type InsertPackInput = { readonly lines: readonly string[]; readonly pack: string };

/** Append `pack: <pack>` right before the closing `---` line of the frontmatter. */
function insertPackBeforeClose({ lines, pack }: InsertPackInput): readonly string[] {
  const parts: string[] = [];
  let hasClosed = false;

  for (const [index, line] of lines.entries()) {
    if (index > 0 && !hasClosed && line.trimEnd() === '---') {
      parts.push(`pack: ${pack}\n`);

      hasClosed = true;
    }

    parts.push(line);
  }

  return parts;
}

/** Add `pack: <pack>` right before the closing `---` of the frontmatter. */
export function addPackKey({ document, pack }: AddPackKeyInput): string {
  const lines = document.match(/[^\n]*\n|[^\n]+/gv) ?? [];
  const parts = insertPackBeforeClose({ lines, pack });

  return parts.join('');
}
