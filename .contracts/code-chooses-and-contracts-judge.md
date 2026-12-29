---
applies: workspaces/cli/src/**
---

# Reviewers and checkers judge the change against the contract

Code can select files, measure changes, point reviewers to evidence and reject answers
that don’t fit the question. It can’t create, drop, rank or change the weight of a finding.

## Why

Counting copied lines can’t tell you whether two callers need to share a decision.

## Bad

The code sets its own limit on copying.

    if (numbers.copied > 100) report.open.push(tooManyCopies(numbers));

## Good

The reviewer checks the copies against the contract.

    copies.length > 0 && `New lines that repeat other code:\n${list(copies)}`

## Exceptions

- If a file leaves the change or a contract goes away, code can close the finding and record why.
- Code can print findings in the coordinator’s order if they all count equally.
