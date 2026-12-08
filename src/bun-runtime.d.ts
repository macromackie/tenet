/** Minimal ambient declarations for Bun built-ins used in the unified Bun single-binary runtime. */
declare namespace Bun {
  type ServeOptions = {
    readonly fetch: (request: Request) => Response | Promise<Response>;
    readonly hostname?: string;
    readonly port: number;
  };
  type Server = {
    readonly port: number;
    stop(closeActiveConnections?: boolean): void;
  };
  function serve(options: ServeOptions): Server;
  const TOML: {
    parse(text: string): unknown;
  };
  const YAML: {
    parse(text: string): unknown;
  };
}

declare module 'bun:ffi' {
  export const FFIType: {
    readonly cstring: 'cstring';
    readonly i32: 'i32';
    readonly u32: 'u32';
  };
  export function dlopen<
    Symbols extends Record<string, { readonly args: readonly string[]; readonly returns: string }>,
  >(
    path: string,
    symbols: Symbols,
  ): {
    readonly symbols: Record<string, (...args: unknown[]) => unknown>;
    close(): void;
  };
}
