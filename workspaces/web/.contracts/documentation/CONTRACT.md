---
id: web.documentation
kind: boundary
owner: web
example: { path: src/terminal.ts, export: renderTerminal, shape: function }
governs:
  - "src/**"
  - "content/**"
  - "public/**"
---

# Public documentation

## Generate the reference from executable definitions. {#reference}

Implements [Four commands](../../../../.contracts/product/CONTRACT.md#four-commands).

Derive commands, options, defaults and formats from the release candidate’s definitions. Compare generated reference content with executable help. Reject drift and undocumented public verbs.

## Verify examples with the standalone binary. {#examples}

Implements [Standalone distribution](../../../../.contracts/distribution/CONTRACT.md#standalone).

Follow one reproducible example from adoption to placement, diagnostic, explanation and successful recheck. Make the caller’s edit explicit. Execute each documented invocation against its declared inputs. Compare output, evidence references and exit status with the published claims. Keep private transcripts and credentials out of public assets.

## Keep the site to eight pages. {#pages}

Implements [Four commands](../../../../.contracts/product/CONTRACT.md#four-commands).

Check generated routes and internal links for `/`, `/quickstart`, `/contracts`, `/check`, `/status`, `/ask`, `/architecture` and `/reference`. Cover sync in the quickstart. Link to the generated reference for option details.
