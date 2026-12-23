---
applies: src/**
---

# Red stays red and green is complete

An open finding closes only when a reviewer says it is fixed, a reason for it is accepted, or the change no longer has the file
or the contract it was about. In the last case the output says so.

A contract counts as kept only when every question about it got an answer. When something was cut short, failed or could not be
understood, the output says so and the exit code is not 0.

## Breaks

    const reply = await reviewers.ask(question);
    if ("unfinished" in reply) return { reused: false };

The contract now looks kept, although nobody answered.

## Keeps

    if ("unfinished" in reply) return { reused: false, unfinished: reply.unfinished };

## Why

An agent lands on green without looking further, so one false green costs more than ten slow runs.
