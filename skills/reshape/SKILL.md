---
name: reshape
description: Find a better design for a part of the codebase and write it down as a contract, so that every later change moves toward it. Use when the owner wants a larger change of shape, or when the same kind of finding keeps coming back in one place.
---

# Reshape

Choose the design you want to end up with before deciding how to get there.
The Tenet commands below require `OPENROUTER_API_KEY` and a connection to OpenRouter.

1. **Define the job.** Name the users, the two most common operations and what hurts today.
   Separate actual constraints, including stored data, permissions and external clients, from conventions
   that can change. Ask the owner only about consequential choices the evidence leaves open.
2. **Trace the work.** Use the supplied rule titles or run `tenet rules <path>`. Open the contracts
   that guide this design. Follow each operation from caller to result. Mark each place that decides
   the same thing. Use `tenet --all <path>` only if you need to audit existing code.
3. **Compare designs.** Trace the same operations in each plausible design, including the one you would
   build today. Try changing a shared rule, then granting one caller an exception. Where would you edit?
   Which callers should change together? Which need to stay independent? Prefer the simplest complete
   system even if reaching it takes a larger change.
4. **Choose one destination.** Explain the tradeoff. Put a durable rule in the contract that owns it.
   Show a regression, a useful step and a finished example. Update a module map if the repository has one.
   See [write-contracts](../write-contracts/SKILL.md) for how to try the rule on existing changes.
5. **Plan the move.** Move callers together when practical. If a staged migration is safer, direct new work
   to the destination, keep existing callers working and name the condition for deleting the old path.
   Verify behavior and data at each step. Remove the old path once that condition holds. Use
   [tenet](../tenet/SKILL.md) to review the whole change.

Suppose twelve mail senders retry failed jobs. The queue should own retries for queued mail. Move
one sender by enabling queue retries for its jobs and removing its local loop in the same change.
Count the attempts. Check that failures reach the queue and a successful send ends the job.
An interactive password reset may use the same transport but need an immediate answer. Keep that
decision separate.
