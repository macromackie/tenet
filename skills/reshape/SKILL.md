---
name: reshape
description: Find a better design for a part of the codebase and write it down as a contract, so that every later change moves toward it. Use when the owner wants a larger change of shape, or when the same kind of finding keeps coming back in one place.
---

# Reshape

Choose the design you want to end up with before deciding how to get there.

1. **Define the job.** Name the users, the two most common operations and what hurts today.
   Separate actual constraints, including stored data, permissions and external clients, from conventions
   that can change. Ask the owner only about consequential choices the evidence leaves open.
2. **Trace the work.** Read the code and `tenet rules <path>`. Use `tenet --all <path>` to find existing
   problems. Follow each operation from its caller to its result. Mark each place that decides the same thing.
3. **Compare designs.** Sketch the simplest design you would build today, one using an existing tool or
   library, and one that makes the common edits easiest. For each, trace both operations again. What must
   someone know? Where does each decision live? What disappears? What becomes harder? Compare all three
   against the same needs. Prefer the simplest complete system even if reaching it takes a larger change.
4. **Choose one destination.** Explain the tradeoff. Put a durable rule in the contract that owns it.
   Show a regression, a useful step and a finished example. Update a module map if the repository has one.
   See [write-contracts](../write-contracts/SKILL.md) for how to try the rule on existing changes.
5. **Plan the move.** Move callers together when practical. If a staged migration is safer, direct new work
   to the destination, keep existing callers working and name the condition for deleting the old path.
   Verify behavior and data at each step. Remove the old path once that condition holds.

For example, suppose twelve mail senders retry failed requests. The queue should own retries. Move one
sender by enabling queue retries for its jobs and removing its local loop together. Verify the maximum
number of sends on failure. Route new senders through the queue. Keep local retries for jobs that still
need them and delete the helper when the last sender moves.
