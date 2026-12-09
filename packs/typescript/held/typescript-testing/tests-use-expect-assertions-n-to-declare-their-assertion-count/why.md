Held back because requiring `expect.assertions(n)` locks TypeScript projects to Jest/Vitest `expect` APIs and breaks `node:test` + `node:assert`, `bun:test`, and property-based runners.
