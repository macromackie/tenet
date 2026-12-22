---
id: web.documentation
kind: boundary
owner: web
example: { path: src/terminal.ts, export: renderTerminal, shape: function }
governs:
  - "build.ts"
  - "src/**"
  - "content/**"
  - "public/**"
scopes:
  reference: ["build.ts", "src/{reference,render}.ts", "content/**"]
  examples: ["build.ts", "src/walkthrough/**", "src/{terminal,reference,render}.ts", "content/**"]
  playback:
    - "src/{playback,terminal,render}.ts"
    - "src/walkthrough/**"
    - "content/{check,quickstart}.ts"
    - "public/**"
  pages: ["build.ts", "src/{render,reference,terminal}.ts", "content/**", "public/**"]
---

# Public documentation

## Generate the reference from executable definitions. {#reference}

Implements [Four commands](../../../../.contracts/product/CONTRACT.md#four-commands).

Derive commands, options, defaults and outputs from the release candidate. Compare the reference with executable help. Test the bare status alias, default change scope, PR base, whole-repository audit and forced fresh check. Reject drift and undocumented verbs.

## Verify examples against the candidate and core CLI. {#examples}

Implements [Standalone distribution](../../../../.contracts/distribution/CONTRACT.md#standalone).

Verify `--version`, `--help`, `status`, `sync`, and fail-fast exit 3 on missing `OPENROUTER_API_KEY` against the standalone binary. Reproduce the walkthrough's `check` and `ask` examples in-process through `@tenet/core`'s CLI entrypoint with a scripted `ReviewProviderService` stream from adoption and placement to a confirmed finding, an evidence-backed follow-up answer, the caller’s edit and a successful recheck. Show how unaffected rows differ from unchanged passes. Include a missing prerequisite and its gap. Run each published invocation against declared inputs. Verify output, evidence references and exits. Use public fixtures. Exclude credentials and private session data.

## Represent the live checklist faithfully. {#playback}

Implements [Row outcomes](../../../../.contracts/evidence/CONTRACT.md#outcomes).

Use committed states in terminal examples. Show an early confirmed diagnostic while another row remains open. Keep counts and the final review consistent. Check playback and the static fallback headlessly. Distinguish illustrative timings from measurements.

## Keep the site to eight pages and plain English. {#pages}

Implements [Four commands](../../../../.contracts/product/CONTRACT.md#four-commands).

Check generated routes and internal links for `/`, `/quickstart`, `/contracts`, `/check`, `/status`, `/ask`, `/architecture` and `/reference`. Cover sync in the quickstart and link to the generated reference for option details. Write for a developer using Tenet for the first time: explain what Tenet checks, who makes edits, how parallel review works and what pass, fail and inconclusive mean without unnecessary internal jargon.
