---
applies: workspaces/cli/src/**
---

# Keep findings open until they’re resolved

Keep a finding open until a reviewer confirms the fix or a checker accepts the author’s reason.
If the file leaves the change or the contract goes away, close the finding and tell the author why.

A folder review leaves findings elsewhere open. Changing `applies` alone never resolves a finding.

## Why

An author can rewrite the line a reviewer quoted and leave the bug intact.

## Bad

    memory.findings = memory.findings.filter(({ path, quote }) => contains(snapshot.read(path), quote));

## Good

    if (settled.decision === "fixed") finding.state = "fixed";

## Exceptions

- `tenet eval` reuses answers on past changes. Each version of the contract gets its own findings.
