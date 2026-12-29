---
applies: workspaces/cli/src/**
---

# A review can pass only when every question has an answer

Pass a contract only after all its checks finish. If a check fails, stops early or returns
an unreadable answer, tell the author and exit with a nonzero status.

## Why

An agent can treat a timeout as permission to merge if Tenet exits with 0.

## Bad

This loses the reason the check stopped.

    if ("unfinished" in reply) return { reused: false };

## Good

    if ("unfinished" in reply) return reply;
