---
name: typescript-react-components
description: React components expose typed props, named handlers and constants for visible text.
governs:
  - "**/*.tsx"
---

# React components

A component's props are its interface. These clauses keep props typed and closed, handlers named and short, and visible
text in one place, so a component can be used without reading its body.

## Mutually exclusive component modes, such as controlled and uncontrolled, are a discriminated union of prop types with the other mode's props typed `never`.

Pack.

Props that allow both modes at once let a caller pass a value and an initial value and get neither. A union that types
the other mode's props `never` makes the mix a compile error.

## Visual choices such as `size`, `tone` and `density` are string-literal union props, never open `string`.

Pack.

An open `string` accepts any typo and gives the caller no list to choose from. A union of literals is the list.

## Exported prop types never include third-party component, chart, animation or data-layer types.

Pack.

A third-party type in a public prop ties every caller to that library and its version.

## A collection component is generic over its record type, so its callbacks receive the caller's record type.

Pack.

A callback typed with a generic record forces callers to cast. A generic component hands them back their own type.

## An inline event handler is an arrow function with an expression body, never a block, a comma sequence or a `function` expression.

Pack.

A handler that holds logic in the markup hides it from tests and review. Call a named function in one expression.

Check: `node {assets}/checks/inline-handlers.mjs {scope}`

## A function declared for an event handler is named `on` plus what it handles, never `handle` plus what it handles.

Pack.

`on` plus the event is the name React itself uses for handler props, so one prefix covers both sides.

Check: `node {assets}/checks/handler-names.mjs {scope}`

## A JSX element spreads only a call expression, and a story spreads only its `args`.

Pack.

Spreading a whole object passes props nobody chose, which is how unknown attributes reach the DOM. Spread only the
result of a call that picks them.

Check: `node {assets}/checks/prop-spreads.mjs {scope}`

## Visible text is never written as a string literal child of markup; it comes from a named constant or a message module.

Pack.

Text in markup cannot be translated, searched or reused. Keep it in a constant or a message module.

Check: `node {assets}/checks/markup-text.mjs {scope}`

## An attribute value is never an object or array literal written in the component; it is a module-level constant or a `useMemo` result.

Pack.

A literal in an attribute is a new object on every render, which defeats memoisation in every child.

Check: `node {assets}/checks/attribute-literals.mjs {scope}`

## Each value domain has one shared control named for its value, and its change callback receives the domain value, never a raw event.

Pack.

One control per value domain, such as a money input, keeps parsing and formatting in one place, and its callback gives
the caller the value it wants.

## A cleared number or selection is reported as an explicit empty value, never as zero, an empty string or the first option.

Pack.

Zero, an empty string and the first option are real values. Reporting them for a cleared field makes a cleared field
look filled.

## A value control accepts either a controlled value with a required change callback or an initial value, never both.

Pack.

A control that takes both is controlled by two sources and follows neither reliably.

## In a project that uses Storybook, every exported component has a sibling story file.

Pack.

A story per component shows every state a reviewer can check and keeps the catalogue complete.

Check: `node {assets}/checks/component-stories.mjs {scope}`

## Stories render from fixed synthetic data without application providers, live services or credentials.

Pack.

A story that needs providers or services breaks when they change, and one with credentials leaks them.
