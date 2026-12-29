import pierre from "@pierre/theme/pierre-light";
import { codeToHtml } from "shiki";

export function highlightMarkdown(source: string) {
  return codeToHtml(source.trimEnd(), {
    lang: "markdown",
    theme: {
      name: pierre.name,
      type: pierre.type,
      colors: pierre.colors,
      tokenColors: [...pierre.tokenColors],
    },
    colorReplacements: {
      "#0a0a0a": "var(--ink)",
      "#636363": "var(--muted)",
      "#199f43": "var(--good)",
      "#693acf": "var(--coordinate)",
      "#d47628": "var(--check)",
      "#d5512f": "#b54221",
    },
  });
}
