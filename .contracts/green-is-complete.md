---
applies: workspaces/cli/src/**
---

# Green means that every question got an answer

A contract counts as kept only when every question about it got an answer. When something was cut short, failed or could not be
understood, the output says so and the exit code is not 0.

## Why

An agent lands on green without looking further, so one false green costs more than ten slow runs.

## Bad

The contract now looks kept, although nobody answered:

    const reply = await reviewers.ask(question);
    if ("unfinished" in reply) return { reused: false };

## Good

    if ("unfinished" in reply) return { reused: false, unfinished: reply.unfinished };
