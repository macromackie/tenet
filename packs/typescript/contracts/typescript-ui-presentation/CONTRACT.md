---
name: typescript-ui-presentation
description: UI code uses accessible semantic controls, design tokens and deterministic display values.
governs:
  - "**/*.tsx"
---

# UI presentation

What a user sees and operates should work for every user and look the same on every render. These clauses keep controls
semantic and accessible, styles in tokens and displayed values deterministic.

## No click handler is attached to a non-interactive element such as `div` or `span` without a `role` and keyboard handler.

Pack.

A clickable `div` cannot be reached with the keyboard or announced by a screen reader. Use a `button`, or give the
element a role and a key handler.

Check: `node {assets}/checks/clickable-elements.mjs {scope}`

## Every `<img>` has an `alt` attribute, every `<a>` has an `href`, and every `<button>` has a `type`.

Pack.

An image without `alt`, a link without `href` and a button without `type` each break a browser default: screen readers,
navigation and form submission.

Check: `node {assets}/checks/required-attributes.mjs {scope}`

## Every control has an accessible name, and an icon-only control has an explicit text label.

Pack.

A control without a name is announced as nothing. An icon needs a text label, visible or not.

## Links are used for navigation and buttons for actions, and each custom overlay returns focus to its invoker when it closes.

Pack.

A button that navigates breaks open-in-new-tab, and an overlay that drops focus leaves a keyboard user lost.

## A selection or destination changes only on activation, never on hover or focus alone.

Pack.

A change on hover or focus moves the page under a user who is only looking.

## Color literals such as `#fff` or `rgb(` appear only in the token source, never in components.

Pack.

A color written in a component escapes the theme and dark mode. Use a design token.

Check: `node {assets}/checks/color-literals.mjs {scope}`

## A public component exposes supported visual choices as named variants and accepts no arbitrary class or style override.

Pack.

An arbitrary override lets every caller restyle the component, so the design system no longer holds.

## A variant's style is selected by indexing one definition keyed by the variant's members, never by comparing the variant with a member.

Pack.

One table keyed by variant shows every style at once, and the compiler flags a missing variant.

## Dates and numbers are formatted with a locale and time zone passed in, never with an argument-less `toLocaleString()` or `Intl` formatter.

Pack.

Output that depends on the machine's locale and zone differs between server and browser, and between users.

Check: `node {assets}/checks/locale-formatting.mjs {scope}`

## A rendered list is keyed by a stable record identifier, never by the array index.

Pack.

An index key ties state to a position, so inserting a row moves every row's state to its neighbor.

Check: `node {assets}/checks/index-keys.mjs {scope}`
