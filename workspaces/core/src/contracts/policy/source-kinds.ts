export const typescript = /\.(?:[cm]?ts|tsx)$/u;
export const javascript = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
export const python = /\.pyi?$/u;
export const rust = /\.rs$/u;

export const source = /\.(?:[cm]?[jt]s|[jt]sx|py|rs)$/u;

export function applies(clause: string, path: string) {
  if (clause.startsWith("typescript@2#")) return typescript.test(path);
  switch (clause) {
    case "typescript@1#explicit-exports":
      return typescript.test(path);
    case "python@1#package-boundaries":
      return path.endsWith(".py");
    case "rust@1#unsafe-containment":
      return rust.test(path);
    case "universal@1#acyclic-components":
    case "universal@1#file-ceiling":
    case "universal@1#function-ceiling":
      return source.test(path);
    default:
      return true;
  }
}
