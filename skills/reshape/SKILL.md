---
name: reshape
description: Find a better design for a part of the codebase and write it down as a contract, so that every later change moves toward it. Use when the owner wants a larger change of shape, or when the same kind of finding keeps coming back in one place.
---

# Reshape

Agents carry out a redesign much better than they choose one. So choosing is its own step, done with fresh eyes and before any code.

1. **Say what it is for.** In three sentences: what this part does for the people who use it, what must stay true, and what hurts today. Get the
   owner to agree with these before going on.
2. **Look at what is there.** Run `tenet --all <path>` and read the code. Note how many ways there are to do each job.
3. **Ask three designers.** Start three subagents that cannot see each other. Give each the same three sentences and the code, and a different
   starting point:
   - the smallest design that does the job, if you started today
   - the design that a widely used open-source project would give you, and what you could then delete
   - the design with the fewest things to know before changing it

   Each returns one page: the modules and the job of each, the path of the two most common operations, what gets deleted, and what
   gets worse.
4. **Pick one.** Compare them on what a newcomer has to know, on how many places a typical change touches, and on lines deleted. Do not
   average them. Tell the owner which one you chose and what it costs.
5. **Write the target down.** Update the table in `every-file-has-a-home`, and add a contract for each rule the new shape depends on. Show
   the old shape under "Bad" and the new one under "Good". The [write-contracts](../write-contracts/SKILL.md) skill says how, and how to
   try each one.
6. **Move in steps that each land on their own.** Tenet only objects to changes that move away from the target, so old code can wait
   its turn. Delete the old way as soon as its last caller has moved.
