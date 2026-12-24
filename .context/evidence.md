---
type: benchmark
title: Evidence
description: The measurements and studies behind Tenet's choices, and what is still a guess.
---

# Evidence

"Measured" means we ran it in December 2026. Everything else links to its source.

## The first Tenet

- **Reviews often did not finish.** In 57 merged pull requests across two product repositories, 49 landed with an incomplete
  review. Hence the short questions, the time limit and resuming.
- **It grew as it was corrected.** It restarted at 26,810 lines and held 71,644 a week later. Hence principle 8 and the cap on
  our own source.
- **Nobody reads the review but the agent.** Of 75 sampled pull requests, 74 were merged by whoever opened them. Hence the
  summary line, which makes an override visible because nothing can make it impossible.

## Reviewing with models

- Short, bounded reviews with files chosen by code beat a free-roaming agent on precision, 33.9% to 7.2%, and took 83 seconds
  instead of 13 minutes, but found fewer problems
  ([OpenCodeReview](https://github.com/alibaba/open-code-review)).
- No model found more than 58% of known bugs in 30 pull requests in one pass
  ([Kodus](https://codereviewbench.com/leaderboard), read December 22, 2026). A second run is therefore a real chance of a
  false green, which is why findings are remembered.
- Judges changed their verdict in 62 to 91% of cases against someone who kept adapting the argument, mostly wrongly
  ([Jagged Judges](https://arxiv.org/abs/2608.12645)). The same reply did less harm when a judge saw both sides at once in a new
  conversation ([Kim and Khashabi](https://arxiv.org/abs/2509.16533)). Hence a coordinator to talk to, and a fresh checker to decide.
- **A reviewer needs the whole change.** Measured: a real permission bug in a change of 122 files was found in 11 of 11 runs when every
  reviewer saw all of it, and in 6 of 11 when each saw a quarter.
- **Counting what is left over helps.** Measured: a value that nothing read any more was found in 3 of 9 runs, and in 7 of 7 once the reviewer was
  shown the names the change had stopped using.
- **A contract's list is read as complete.** Measured: a second index for the same columns was found in 1 of 8 runs when the contract said to look
  for "a function, type, helper or dependency", and in 8 of 8 when the list named an index.
- **Reviewers ask for comments when nothing else is wrong.** Measured: of 82 findings on real changes that asked for a comment, 62% were a matter
  of taste. Of the 38 others, 34% were. The good ones named other code that did the same thing the usual way, and now the contract
  asks for that.
- **A checker that has to name the failure lets fewer false alarms through.** Measured on 363 findings that reviewers had made on real
  changes to one private repository: about a third fewer false alarms stood, and about one true finding in 25 was lost. Reports of four
  serious bugs in the same changes stood in 25 of 27 tries, and in 74 of 75 before. Showing the checker more code first changed little. The numbers are in the [evals](../evals/README.md).

## Contracts that work

- **A missing rule is missed by everyone.** Measured: a change to a private repository lost people's unsaved work in two places. The contracts it
  had found neither in 3 reviews. One new contract, about 30 lines long, found both in 3 of 3. It also said 3 to 5 things about eight other changes,
  and most of those look worth fixing.
- **A vague contract can look as if it works.** Measured on the made-up app: "Things are closed properly" found the problem it was written for in 3
  reviews of 3, as the finished rule did, because its example showed that very problem. The contract about contracts called it vague and
  said what to name. So one number is not enough, and a contract is reviewed as well as tried.
- **Contracts can be reviewed like code.** Measured: of four bad contracts written for the evals, it caught all four in each of three runs, and both good
  ones passed. On the 30 contracts of a private repository it reported 7 problems in 28 seconds. Two were clearly right, because `applies` left out
  files where the rule can be broken, and one was wrong. In our own it found one that held two rules, which are now two contracts.
- **Examples can say the wrong thing.** Measured: a small model that was not told which examples were bad read those of 46 contracts for $0.016 in
  all. It found the one we had made wrong on purpose, one that its own contract allowed under "Exceptions", and one of ours that did not
  follow from the rule.

## Moving toward the best design

- Quality advice in a prompt gave a better start and the same decay
  ([SlopCodeBench](https://arxiv.org/abs/2603.24755)). Naming the problem after every edit nearly removed it
  ([follow-up study](https://arxiv.org/abs/2611.23817)).
- Rules kept beside the code were followed far more often than the same rules in a central document
  ([study](https://arxiv.org/abs/2607.02389)). Hence nested `.contracts/`.

## Perplexity

- **It carries signal, and not a lot.** Measured: we trained the model on a repository just before each change, scored every
  added line, and checked whether the line still existed at the end of the week. Only lines that appeared once were counted,
  so that a common line could not look like a survivor.

  | Repository | Added lines | Rewritten, least surprising tenth | Rewritten, most surprising tenth | Same change, same length (0.5 is chance) |
  | --- | ---: | ---: | ---: | ---: |
  | A | 21,280 | 8% | 23% | 0.59 |
  | B | 8,025 | 2% | 8% | 0.56 |
  | C | 23,325 | 5% | 8% | 0.52 |
  | first Tenet | 16,354 | 13% | 14% | 0.51 |

  So it is a reason to look and not a reason to fail.
- **Showing reviewers the surprising lines makes them quieter.** Measured in 24 runs on eight real changes: with the list they reported 3.5 problems
  for each run, without it 4.8. What was worth fixing stayed about the same, 0.6 and 0.7. The lines themselves did not lead anywhere: none of the
  11 different problems on a listed line was worth fixing.
- **It cannot tell a good finding from a bad one.** Measured: the perplexity of the quoted line separated findings worth fixing from matters of
  taste no better than chance (0.45, where 0.5 is chance). It did predict which lines reviewers quote (0.69). So it belongs in the question,
  and not in the decision.
- Buggy lines are more surprising to this kind of model ([Ray and others](https://arxiv.org/abs/1506.01159)), and models
  handle surprising code worse once length is held equal ([ICML 2026](https://arxiv.org/abs/2602.07882)).
- **The average rewards pasting.** Measured: a second copy of a 7,969-line folder improved a naive score by 11%. Hence copies
  are taken out and counted separately.

## Still a guess

- The [evals](../evals/README.md) use a small made-up app and a few runs of each. They are good for comparing two versions of Tenet. The 30 real
  changes beside them come from one team, and none of them tested `every-file-has-a-home`.
- No study we found shows that lower perplexity, or a smaller codebase, makes later agent work more correct.
- Whether agents run Tenet unasked, and whether a codebase gets easier to work in after months of it, can only be seen in use.
