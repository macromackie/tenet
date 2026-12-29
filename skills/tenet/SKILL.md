---
name: tenet
description: Review a diff against the rules in .contracts/ and resolve issues before committing or opening a pull request.
---

# Tenet

Every command except `--help` and `--version` needs a valid `OPENROUTER_API_KEY` and a connection
to OpenRouter. If the owner wants starter rules, `tenet init` adds six without replacing existing files.

## Review a change

1. **Before editing**, read the rules for the paths you plan to change. You can group them in
   one command, like `tenet rules src/mail src/queue`.
2. **Start `tenet` as soon as the diff is ready.** Include tests you plan to commit and fix known
   failures first. Allow two minutes. Run remaining checks alongside it without editing the tree.
   Write any temporary test now, outside the checkout. Reuse passing results if files and inputs match.
3. **Read the full report**, including `.tenet/issues.txt` if named. Check the scope, accepted reasons
   and any uncovered files. Verify uncovered files yourself.

**Finish when the whole diff passes (exit 0) and your checks confirm the request and the behavior
you need to preserve.** A reply can give you that pass. Run another check only if you can name
a remaining doubt or the repository requires it.

## If something fails

- **A test fails.** Check the failing assertion against the request. If you expect unchanged behavior,
  try that input on the original code. Fix real failures even after a pass. Rerun the failing test
  alongside the next review.
- **An issue is open (exit 1).** Compare “Done when” with the contract and request. Reproduce the
  failure with the reported arguments or find the design rule the change breaks. Fix related issues
  together where the decision belongs. Check the diff and start `tenet` once for the batch.
  Check a caller the fix could miss. Can a suspended member still enter through an old link?
  Can they still visit their other studio?
- **You have a question, correction or exception.** Use `tenet reply` instead. It checks edits too.

      tenet reply "In 1, old emails still link to this URL. What would settle 2?"

  Give the issue number and evidence. State where any exception applies. Read the latest decision
  for each finding. For “Narrowed”, follow the revised “Done when”.
- **Advice conflicts with a test or an earlier review.** Check the same input against the request
  and original behavior. Keep a working fix and its test. Change an expectation only when the
  request, existing behavior or owner decision shows it was wrong.
  Reply once with the rule and observed result. If the decision still needs the owner, leave
  the issue open and ask them. Only repeat a dispute with new evidence.
- **Review stopped early.** Resume with the printed command, even if you also saw open issues.
  Exit 2 means no verdict. Follow the message to restore access or check coverage.

## Before landing

By default `tenet` reviews the diff from the merge base with the main branch, including uncommitted
work. A reply keeps the previous paths and comparison on this branch, including `--all`.
If you filtered by path or used `--all`, run `tenet` on the whole diff before committing.
Edits after a pass need review.

The summary’s tree ID should match the start of `git rev-parse HEAD^{tree}` after committing.
If it differs, review the committed change. Include the summary and accepted reasons in the
pull request, especially any Tenet could not verify.

Use `tenet --version` to identify the installation and `tenet serve` to inspect model calls.
For a recurring miss or false alarm, see [write-contracts](../write-contracts/SKILL.md).
