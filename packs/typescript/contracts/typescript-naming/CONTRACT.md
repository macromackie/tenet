---
name: typescript-naming
description: TypeScript names follow one case convention for types, functions and files.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Naming

One convention lets a reader tell a type from a value and find a file from a name without looking. Acronyms are
cased as words, such as `HttpClient` and `readHttpStatus`. Names that a tool or framework fixes, such as
`[slug].ts` routes, belong in the contract's notes as local exceptions.

## A type, interface or class is named in PascalCase.

Pack.

PascalCase marks a name as a type, so `invoice: Invoice` reads at a glance and a value never shadows its type by
accident. Each word starts with a capital, with no underscores or dollar signs.

Check: `node {assets}/checks/type-names.mjs {scope}`

## A function declared with `function` is named in camelCase, except a component in a `.tsx` file, which is PascalCase.

Pack.

camelCase marks a name as a value. A function whose name starts with a capital reads like a class, and callers
reach for `new`. Start with a lower-case verb, such as `readInvoice`. A component is a function whose body returns
markup, and React requires its name to start with a capital.

Check: `node {assets}/checks/function-names.mjs {scope}`

## A source file is named in kebab-case, such as `invoice-total.ts`.

Pack.

Case-insensitive file systems treat `InvoiceTotal.ts` and `invoicetotal.ts` as one file, so mixed case breaks on
another machine. Lower-case words joined by `-` work everywhere. Dotted roles such as `.test` and `.config` are
kebab-case parts too.

Check: `node {assets}/checks/file-names.mjs {scope}`

## An owned boolean variable, parameter or field starts with a predicate or option prefix such as `is`, `has`, `can` or `include`.

Pack.

A prefix makes a boolean read as a question, so `if (isPaid)` reads as a sentence and `paid` cannot be mistaken for an
amount. A prop named for a markup attribute, such as `disabled`, keeps the attribute's name.

Check: `node {assets}/checks/boolean-names.mjs {scope}`

## A function that returns `boolean` is named with a predicate prefix such as `is`, `has`, `can` or `needs`.

Pack.

A predicate prefix tells a caller the function answers a question and changes nothing.

Check: `node {assets}/checks/predicate-function-names.mjs {scope}`

## A name that holds a `Map` or `Set` ends with a plural noun of what it holds, such as `orders` or `seenOrderIds`.

Pack.

A plural says the value holds many, so `orders.get(id)` reads right. A name such as `cache` or `byId` hides what is
inside.

Check: `node {assets}/checks/collection-names.mjs {scope}`

## A numeric limit or duration, named with `timeout`, `limit` or `max`, ends with a unit such as `Ms` or `Bytes`.

Pack.

`timeout = 30` might be seconds or milliseconds, and the wrong guess is off by a factor of a thousand. A time ends with
a time unit, and a limit ends with a unit or the plural noun it counts, such as `maxRetries`. A unit may be spelled out,
such as `Milliseconds`, or be a currency, such as `Usd`.

Check: `node {assets}/checks/measure-names.mjs {scope}`

## A function name that starts in lowercase starts with a verb from the declared verb list, a predicate prefix, `on` or `use`.

Pack.

A verb says what the function does. Event handlers start with `on`, hooks start with `use`, and predicate functions start
with `are`, `can`, `did`, `does`, `had`, `has`, `have`, `is`, `must`, `needs`, `should`, `was`, `were`, or `will`. A
method whose body only returns a field of `this` is named for its field, and language-defined names (`constructor`,
`toJSON`, `toLocaleString`, `toString`, `valueOf`) are left alone.

Allowed leading verbs: `abort`, `accept`, `acquire`, `add`, `adjust`, `admit`, `advance`, `aggregate`, `allocate`,
`allow`, `answer`, `append`, `apply`, `approve`, `archive`, `arm`, `assert`, `assess`, `assign`, `attach`, `audit`,
`authenticate`, `authorize`, `await`, `backfill`, `begin`, `bind`, `block`, `build`, `bump`, `cache`, `calculate`,
`call`, `can`, `cancel`, `capture`, `change`, `check`, `choose`, `claim`, `clamp`, `classify`, `clean`, `clear`, `clip`,
`clone`, `close`, `collect`, `combine`, `commit`, `compare`, `compile`, `complete`, `compose`, `compress`, `compute`,
`configure`, `confirm`, `connect`, `consume`, `continue`, `convert`, `copy`, `count`, `create`, `debounce`, `decide`,
`declare`, `decode`, `decrypt`, `deduplicate`, `defer`, `define`, `delete`, `deliver`, `deny`, `deploy`, `derive`,
`describe`, `deserialize`, `destroy`, `detach`, `detect`, `diagnose`, `diff`, `disable`, `discard`, `discover`,
`dismiss`, `dispatch`, `display`, `dispose`, `divide`, `download`, `drain`, `draw`, `drop`, `dump`, `edit`, `emit`,
`enable`, `encode`, `encrypt`, `end`, `enforce`, `enqueue`, `enroll`, `ensure`, `enter`, `escape`, `estimate`,
`evaluate`, `exchange`, `exclude`, `execute`, `exit`, `expand`, `expect`, `expire`, `explain`, `export`, `expose`,
`extend`, `extract`, `fail`, `feed`, `fill`, `filter`, `finalize`, `find`, `finish`, `fix`, `flag`, `flatten`, `flush`,
`focus`, `fold`, `follow`, `force`, `format`, `forward`, `freeze`, `generate`, `grade`, `grant`, `group`, `grow`,
`guard`, `handle`, `has`, `hash`, `hide`, `highlight`, `hold`, `hydrate`, `identify`, `ignore`, `import`, `include`,
`increment`, `index`, `infer`, `ingest`, `initialize`, `inject`, `insert`, `inspect`, `install`, `invalidate`, `invoke`,
`is`, `issue`, `join`, `judge`, `keep`, `kill`, `label`, `launch`, `layout`, `lease`, `leave`, `limit`, `link`, `list`,
`listen`, `localize`, `lock`, `log`, `look`, `main`, `maintain`, `make`, `map`, `mark`, `mask`, `match`, `measure`,
`merge`, `migrate`, `mint`, `mock`, `mount`, `move`, `multiply`, `mutate`, `name`, `navigate`, `needs`, `normalize`,
`notify`, `observe`, `obtain`, `on`, `open`, `order`, `override`, `pack`, `pad`, `page`, `paginate`, `parse`, `pass`,
`patch`, `pause`, `peek`, `perform`, `persist`, `pick`, `pin`, `place`, `plan`, `play`, `poll`, `pop`, `populate`,
`post`, `prefer`, `prepare`, `prepend`, `present`, `preserve`, `print`, `probe`, `process`, `produce`, `promote`,
`prompt`, `protect`, `provide`, `provision`, `prune`, `publish`, `pull`, `push`, `put`, `qualify`, `query`, `queue`,
`quote`, `raise`, `rank`, `read`, `reap`, `rebuild`, `receive`, `recheck`, `reconcile`, `record`, `recover`, `redact`,
`redeem`, `redirect`, `reduce`, `refresh`, `refund`, `refuse`, `register`, `reject`, `release`, `reload`, `remember`,
`remove`, `rename`, `render`, `renew`, `reopen`, `reorder`, `repair`, `repeat`, `replace`, `replay`, `reply`, `report`,
`request`, `require`, `reschedule`, `reserve`, `reset`, `resize`, `resolve`, `respond`, `restart`, `restore`, `resume`,
`retain`, `retry`, `return`, `reuse`, `reveal`, `review`, `revoke`, `rewrite`, `roll`, `rotate`, `round`, `route`,
`run`, `sample`, `sanitize`, `save`, `scale`, `scan`, `schedule`, `score`, `scroll`, `seal`, `search`, `seed`, `select`,
`send`, `serialize`, `serve`, `set`, `settle`, `share`, `sharpen`, `shift`, `ship`, `should`, `show`, `shuffle`, `sign`,
`signal`, `simulate`, `skip`, `sleep`, `slice`, `sort`, `spawn`, `split`, `start`, `stop`, `store`, `stream`, `strip`,
`submit`, `subscribe`, `subtract`, `sum`, `summarize`, `supply`, `suspend`, `swap`, `switch`, `sync`, `tag`, `take`,
`tally`, `terminate`, `test`, `throttle`, `throw`, `to`, `toggle`, `touch`, `trace`, `track`, `transform`, `translate`,
`trigger`, `trim`, `truncate`, `try`, `unlabel`, `unlock`, `unmount`, `unpack`, `unregister`, `unset`, `unsubscribe`,
`unwrap`, `update`, `upgrade`, `upload`, `upsert`, `use`, `validate`, `vend`, `verify`, `view`, `visit`, `wait`, `wake`,
`walk`, `warn`, `was`, `watch`, `wrap`, `write`, `yield`.

Check: `node {assets}/checks/function-verbs.mjs {scope}`

## A declared name holds no listed abbreviation such as `dir`, `ctx`, `err`, `msg`, `cfg` or `req` as one of its words.

Pack.

An abbreviation saves a few letters and costs every reader a guess. Spell the word. A field of a type is a declared
name, and a shorthand binding such as `const { args } = call` keeps the name of the field it reads, so the field's own
declaration is the one judged.

Banned abbreviations: `arg` (`argument`), `args` (`arguments`), `arr` (`array`), `btn` (`button`), `buf` (`buffer`),
`cb` (`callback`), `cfg` (`config`), `cnt` (`count`), `conf` (`config`), `ctx` (`context`), `cur` (`current`), `curr`
(`current`), `dir` (`directory`), `dst` (`destination`), `el` (`element`), `elem` (`element`), `err` (`error`), `evt`
(`event`), `fn` (`function`), `idx` (`index`), `impl` (`implementation`), `len` (`length`), `mgr` (`manager`), `msg`
(`message`), `num` (`number`), `obj` (`object`), `param` (`parameter`), `params` (`parameters`), `prev` (`previous`),
`ptr` (`pointer`), `req` (`request`), `res` (`response`), `resp` (`response`), `src` (`source`), `str` (`string`),
`svc` (`service`), `tmp` (`temporary`), `val` (`value`).

Check: `node {assets}/checks/abbreviations.mjs {scope}`

## No declared variable or parameter is a single character, idiomatic single-letter type parameters are allowed, and `_` is only for unread values.

Pack.

A one-letter runtime name carries no meaning a reader can search for. Idiomatic single-letter generic type parameters
(`T`, `K`, `V`, `E`, `U`, `R`, `A`, `B`, `S`, `P`) are allowed, and `_` marks a value that is deliberately not read.

Check: `node {assets}/checks/short-names.mjs {scope}`

## A function name that reads a value starts with `read`, not `get`, `fetch` or `load`, and no mixed-case name holds two capitals in a row.

Pack.

One verb for reading keeps a reader from guessing which of `get`, `fetch` and `load` the codebase uses. `HTTPClient` and
`userID` hide where one word ends, so acronyms are cased as words.

Check: `node {assets}/checks/read-names.mjs {scope}`

## A declaration never reuses a name that an enclosing scope or an earlier statement of the same block already binds.

Pack.

A reused name hides the outer binding, and a reader cannot tell which one a line means.

## No source file has a catch-all role suffix such as `.utils`, `.helpers`, `.common` or `.misc`.

Pack.

A catch-all suffix says the file holds things that have no home. Name the file for what it holds.

Check: `node {assets}/checks/role-suffixes.mjs {scope}`

## A file's stem matches its primary export, changing only the case.

Pack.

A file named for its export is found from the name, and the name is found from the file.
