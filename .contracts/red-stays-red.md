---
applies: workspaces/cli/src/**
---

# Red stays red until someone settles it

An open finding closes only when a reviewer says it is fixed, a reason for it is accepted, or the change no longer has the file
or the contract it was about. In the last case the output says so.

Limiting a review to a folder leaves findings elsewhere open for a later review. Changing a contract’s path
patterns never settles an open finding by itself.

## Why

An agent lands on green without looking further, so one false green costs more than ten slow runs.

## Bad

The finding is gone because its line was edited, and nobody looked at whether the problem is:

    memory.findings = memory.findings.filter(({ path, quote }) => contains(snapshot.read(path), quote));

## Good

    if (settled.decision === "fixed") finding.state = "fixed";

## Exceptions

- `tenet eval` tries a contract on changes that already landed. It keeps answers so that nobody is asked twice, and what one wording
  finds is not carried over to the next.
