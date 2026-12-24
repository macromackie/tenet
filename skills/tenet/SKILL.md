---
name: tenet
description: Review a change against the contracts of its codebase before landing it, and answer what the reviewers find. Use before committing or opening a pull request in a repository that has a .contracts folder.
---

# Tenet

Read `tenet rules <path>` before editing. When the owner wants starter contracts, `tenet init` adds six
without overwriting existing files. The contract in `.contracts/every-file-has-a-home.md` works immediately.
Add a module table only if it helps people find the code.

## Review a change

1. Run `tenet` before committing. Allow two minutes. For a focused review, use `tenet src/mail`.
   To include existing code in that directory, use `tenet --all src/mail`.
2. Read the scope and any uncovered files. Each issue has one number, even if several contracts are involved.
   Read the quote, the consequence and “Done when”. With a key, a checker has reviewed the proposed fix.
   Reproduce the failure. Fix the cause and test both the failing case and the behavior that needs to keep
   working. Then run the printed command.
3. To explain an exception or ask a question, reply once for all the issues.

       tenet reply "1 is needed because earlier messages still load that URL. What would settle 2?"

   A reply reads your current edits with the same paths and comparison as the last review on this branch.
   Each contract can accept or refuse a reason independently. Give a fact the checker can verify. After two
   refusals, fix the problem or ask the owner. If the reason applies more widely, consider adding it to
   the contract's exceptions.
4. Run `tenet` for the whole change before relying on a focused pass. Include the summary and any accepted
   reasons in the pull request, especially those Tenet could not verify. Follow the repository's merge checks.

| Exit | Next step |
| --- | --- |
| 0 | Check the selected paths, comparison and exceptions. Continue the repository's normal checks. |
| 1 | Fix or explain open issues. For unanswered questions, follow [Without a model key](#without-a-model-key). |
| 2 | No verdict. Resume with the printed command or check the reported problem. |

## Without a model key

Tenet writes `.tenet/questions.md`. If the user and repository allow delegation, give the printed task to a fresh agent and
repeat the exact command after it answers. Otherwise tell the user the independent review is still pending. Do not review your own
work as the independent agent. Handoff findings are unconfirmed. Begin a reply with one issue number.
If you set or unset `OPENROUTER_API_KEY`, restore its previous setting to reply, or run the original review
command again to start with the new method.

Use `tenet --version` to identify the installation and `tenet serve` to inspect model calls.
For a recurring miss or false alarm, see [write-contracts](../write-contracts/SKILL.md).
