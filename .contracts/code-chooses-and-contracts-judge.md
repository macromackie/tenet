---
applies: src/**
---

# Code chooses and counts, and only a contract judges

Whether a change is good is decided by a reviewer who holds a contract. Code may pick files, count things, point a reviewer at a
place, and refuse an answer that does not fit the question. It never makes a finding, drops one, ranks one or changes how much one
matters.

## Allowed

- Code may close a finding whose file has left the change or whose contract is gone, and says so in its note.
- Code may print findings in the order that the coordinator gave, as long as every one of them counts the same.

## Breaks

    if (numbers.copied > 100) report.open.push(tooManyCopies(numbers));

If copying matters, a contract says so, and a reviewer is shown the copies.

## Keeps

    copies.length > 0 && `New lines that repeat other code:\n${list(copies)}`

## Why

The first Tenet answered each wrong verdict with more code that judged, and grew by two thirds in a week.
