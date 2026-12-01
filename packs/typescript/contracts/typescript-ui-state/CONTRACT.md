---
name: typescript-ui-state
description: Presentation components render supplied data, hold only ephemeral state and report intent.
governs:
  - "**/*.tsx"
---

# UI state

Presentation components show what they are given and report what the user wants. These clauses keep fetching, ordering
and saved data out of them, and keep the read, draft and motion states honest.

## Usable results stay visible while the same resource refreshes, and a failed initial read shows an actionable failure with a retry.

Pack.

Blanking results on every refresh makes the page flicker, and a failure with no retry leaves the user stuck.

## Each public component has a doc comment next to its source that states its purpose, when to use it and a nearby alternative or misuse.

Pack.

A component without guidance gets used where a sibling would fit better. The doc comment is where the next user looks.

## A data table receives rows already filtered, ordered and windowed, and takes sorting and paging as controlled values with callbacks.

Pack.

A table that sorts and pages itself hides the order from the URL and the server. Controlled values keep one owner.

## A data table has a caption that names its records and a caller-supplied empty-state message.

Pack.

A caption tells assistive technology what the rows are, and the caller knows what to say when there are none.

## A presentation component renders explicit inputs and reports intent through callbacks, and imports no router, network client, data-fetching library or credential store.

Pack.

A component that fetches or routes cannot be shown in a story or reused on another page.

## A shared component library holds only product-neutral primitives, and product entities and business rules stay in applications.

Pack.

Product rules in a shared library tie every product to one of them.

## A presentation component holds only ephemeral state such as disclosure, focus and unsaved drafts, and never keeps a copy of a supplied record.

Pack.

A copy of a supplied record goes stale when the record updates, and the component shows old data.

## A component renders supplied collections in the supplied order and never filters, sorts, paginates or fetches them.

Pack.

A component that reorders its input disagrees with the caller about what row three is.

## A key binding is defined once and every displayed shortcut label is derived from that definition.

Pack.

A shortcut label typed by hand drifts from the binding it describes.

## An animation is released on unmount, honors `prefers-reduced-motion` and pauses when its element leaves the screen.

Pack.

An animation that keeps running after unmount or off screen wastes power, and motion can make some users ill.

## A component transition animates only opacity and transforms, and state changes made mid-animation retarget from the current state.

Pack.

Opacity and transforms animate on the compositor without layout. Retargeting from the current state avoids a jump.
