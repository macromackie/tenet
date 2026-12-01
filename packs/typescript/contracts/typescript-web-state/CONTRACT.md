---
name: typescript-web-state
description: TypeScript web code keeps server data, URL state, writes and request paths in one owner each.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Web state

Web code has many copies of the same facts: the URL, the cache, the server and the form. These clauses give each fact
one owner: paths in path modules, server data in one cache, view state in the URL and writes defined beside their
resource.

## Code never writes a request path as a template literal or `+` concatenation that starts with `/`, outside a file whose name ends in `-paths.ts`.

Pack.

A path built in place is a second copy of the route that drifts from the server. Build it in a paths module named
`*-paths.ts`.

Check: `node {assets}/checks/request-paths.mjs {scope}`

## Each operation has one path function that takes all variable parts as named fields and returns the whole path and query.

Pack.

One function per operation is the one place a route can change, and named fields keep arguments from being swapped.

## A path function percent-encodes each text part and builds the query with a query encoder, so callers pass raw values.

Pack.

Encoding in one place means callers pass raw values and a name with `/` or `&` cannot break the path.

## A paths file holds only path functions and their private helpers, and its module entry point re-exports it as one namespace.

Pack.

A paths file that only builds paths can be shared by server and client, and one namespace keeps every caller alike.

## Each directly callable server entry point, such as a loader, mutation handler or API route, authorizes the viewer before it reads restricted data.

Pack.

A server entry point can be called directly, without the page that usually guards it. It must check access itself.

## Navigation destinations are links with real URLs, and modified clicks, external destinations and downloads keep their native behavior.

Pack.

A link with a real URL can be opened in a new tab, copied and crawled. A click handler that navigates breaks all three.

## Public pages render core copy, headings and navigation anchors in the server HTML, and their server render reads no browser-only global and no session.

Pack.

Core content in server HTML is fast, crawlable and works before scripts load. Browser globals and sessions do not exist
on the server.

## Hydration only attaches interaction to server markup, and public content is never covered by a startup overlay or loading screen.

Pack.

An overlay over server markup hides content that is already there and delays the first paint for no gain.

## Interactive server data lives in one client cache, with each read defined once and keyed by every input that changes its response, viewer included.

Pack.

Two caches for one resource disagree, and a key that misses an input serves one viewer's data to another.

## The cache's cancellation signal is passed to the network request, and a late response for a previous key never replaces the current data.

Pack.

A request that outlives its key wastes the network, and a late answer for an old key shows the wrong data.

## Each route declares its accepted search parameters, validation and defaults, omits default values from URLs, and replaces invalid values with defaults.

Pack.

Declared parameters with defaults make every URL valid and keep URLs short and stable.

## Each write and its cache effects are defined once beside the resource, and a write is shown as saved only after the server acknowledges it.

Pack.

A write defined at each call site updates the cache differently each time. Showing it saved early lies when the server
rejects it.

## A write is retried automatically only when the endpoint accepts an idempotency key that every retry reuses, and duplicate submissions are blocked while pending.

Pack.

A retry without an idempotency key can apply the write twice, and so can a double click.

## A one-time secret returned by a write stays in the initiating form's state, never in the cache.

Pack.

A cached secret outlives the form that should show it once, and other components can read it.
