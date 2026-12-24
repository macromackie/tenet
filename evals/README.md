# How well Tenet works

A made-up app, [Toolshed](repository/README.md), and 43 changes to it with known answers. 25 of the changes break one or two contracts, 27
breaks in all. The other 18 are good changes that look a little suspicious. Half were used while tuning the prompts ("tune") and half
were kept for checking ("hold"). There are also 20 disputes, where an author gives a true reason or a false one.

## Results

Measured on December 23, 2026, with the models in [`src/reviewer.ts`](../src/reviewer.ts). Versions 0.1 to 0.4 on this page are builds of
Tenet 2 from before its release, and not the first Tenet.

| | Tenet, 7 runs | One agent with every contract, 2 runs |
| --- | ---: | ---: |
| Planted problems found | 148 of 161 (92%) | 38 of 46 (83%) |
| Good changes that came back clean | 112 of 112 | 32 of 32 |
| Findings that look like false alarms | 2 | 0 |
| Time for one change, middle and longest | 7 s, 18 s | 9 s, 18 s |
| Cost of all 37 changes | $0.41 to $0.68 | $0.04 to $0.07 |

The one agent is Claude Haiku 5.5, the model Tenet uses for its reviewers, with the same change and tools, at medium effort. So splitting the
work and taking a second look finds half of what a single agent misses, and takes no longer.

Of the 13 that Tenet missed, 7 were `no-more-extensions` (see Known gaps), 2 were in `close-a-branch`, and 4 were found and then thrown out by
the checker. In two of those, a search had shown it a line of one table, and it took it for another. Searches now say which table or
function a line is in. The checker judged that claim, in four wordings, 32 times with each kind of search. It kept the claim in 19
before and in all 32 since, in the same time. The last four of the seven runs have the new search. They found 86 of 92.

Those seven runs are from before 0.4, when every finding had a checker of its own and a reason had one with other instructions.
Since 0.4 one checker does both, and takes all that a reviewer finds together. We compared the two on the same afternoon:

| | 0.3.0 | 0.4.0 |
| --- | ---: | ---: |
| Planted problems found | 43 of 46 | 64 of 69 |
| Good changes that came back clean | 32 of 32 | 48 of 48 |
| Findings that look like false alarms, for each run | 1 and 4 | 0, 1 and 2 |
| Disputes decided correctly | 40 of 40 | 60 of 60 |
| Time for a small change, middle and longest | 9 s, 19 s | 9 s, 19 s |
| 54 files, middle of 4 runs in turns | 14 s | 11 s |
| 122 files, middle of 4 runs in turns | 17.5 s | 17.4 s |
| Cost of all 37 changes | $0.57 and $0.60 | $0.48 to $0.65 |

The first of the three runs of 0.4.0 checked all findings of a contract together, however many reviewers it had. Asked twice about the
same 288 findings on the 122 files, one at a time, the old instructions let 138 and 141 stand and the new ones 136 both times.

All 20 disputes were decided correctly in each of three runs, in a middle time of 5 seconds. One answer had to be changed first. Tenet kept
refusing a reason that we had marked as true, because it said nothing about refunds, which the change treats the same way. It was right.

In 2.1.0 the parts of a contract got new names and a new order: Why, Bad, Good and Exceptions. One run over all 37 changes found 21 of 23
planted problems, all 16 good changes came back clean, one finding looks like a false alarm, and all 20 disputes were decided correctly.
A second run over the half that was kept for checking found 11 of 12. That is what the old names gave too.

Since then there are six more changes, each of which adds a contract: a wish, two rules on one page, an example that keeps the rule, a
pattern wider than the rule, and two good ones. They belong to `every-contract-can-be-broken`. The tables above are from the 37 changes before
that. One run over all 43 found 24 of 27 planted problems, all 18 good changes came back clean, and nothing looked like a false alarm. It took
8 seconds for the middle change and 15 for the longest, and cost $0.78 in all. In three runs over the six new ones, all four bad
contracts were caught and both good ones passed each time. The wording before that let the third one through in three runs of three, and
the rule now says in its own words that "Good" and "Bad" have to show what they claim.

The checker now also has to say what goes wrong because of a finding (see below). On December 24, on the same 37 changes, in turns:

| | 2.1.0, 3 runs | Now, 6 runs |
| --- | ---: | ---: |
| Planted problems found | 65 of 69 | 125 of 138 |
| Of those that a reviewer found, thrown out by the checker | 1 of 66 | 3 of 128 |
| Good changes that came back clean | 47 of 48 | 95 of 96 |
| Findings that look like false alarms, for each run | 3, 3 and 4 | 1, 1, 1, 1, 1 and 2 |
| Disputes decided correctly | 117 of 120 | 216 of 220 |
| Time for a small change, middle and longest | 10 s, 20 s | 10 s, 22 s |

What a reviewer finds varies from run to run, and this change does not touch reviewers. Two of the three that the checker threw out were
`cleaning-charge`. It is now told to work out for itself what follows, and since then that finding stood in 12 runs of 12. The first
wording also believed false reasons more often (131 of 140 disputes). Now it leaves "what goes wrong" aside when an author gives a reason. One run of the final wording over all
43 changes found 25 of 27 planted problems, all 18 good changes came back clean, and three findings look like false alarms.

Large changes take as long as before. Two of them, with 27 and 50 files, were reviewed three times by each version in turns, in 21 to 36 s
before and 23 to 33 s now. A question to the checker took 3.5 s in the middle with both.

The costs are Pi's own estimates from list prices, without the second copy of a question that was asked twice. The provider's bill for the
same hours was higher.

### On real changes

Merged pull requests from two private product repositories, with contracts written for the test. Tenet 0.1.1 and this version took turns, each
from an empty memory. The first number is the middle run, then come the fastest and the slowest:

| Change | 0.1.1 | Now | Cost |
| --- | ---: | ---: | --- |
| 3 files, 17 lines | 5 s (5 to 7) | 4 s (4 to 5) | $0.01 |
| 9 files, mostly deletions | 21 s (16 to 25) | 11 s (10 to 16) | $0.01 to $0.02 |
| 122 files, 4,470 lines added | 27 s (20 to 36) | 19 s (14 to 23) | $0.06 to $0.22 before, $0.27 to $0.59 now |
| 247 files, 23,686 lines added | 38 s (36 to 39) | 26 s (23 to 34) | $0.60 to $0.70 before, $0.74 to $1.94 now |

Some runs of the new version are from builds of the same day that differ from it in small ways.

On the 9 files there is a value that nothing reads any more. 0.1.1 found it in 13 runs of 13, and this version in 33 of 36. On the 122
files, both found a real permission bug every time. There this version also reports two to eight other problems, where 0.1.1 reported one or two,
because each reviewer has fewer lines to go through. With the contracts as they are worded now it reports two to four, among them a dialog
that was built twice, a field that nobody reads and a sentence that still names the old page.

A run on the 247 files sends about 500 requests of 150,000 tokens. Sending more of them at once did not help (see below), so that is where the
next gain has to come from: fewer requests, or smaller ones.

These times come from a data centre, on one day. The models were half as fast again in some hours as in others, so only runs that took
turns can be compared. A run on the 122 files sends about 100 MB, because every question holds the whole change, so it takes longer on a
slow connection.

### On real changes that had to be repaired

The changes above say little about real work, so we looked through six private repositories for changes that a later commit had to repair,
because they broke a written rule or one of the contracts Tenet starts with. We found 13, and picked 17 other changes of similar sizes that
looked fine to us. Each was reviewed three times, except the largest, which was reviewed once.

| | First wording | Wording since December 23 |
| --- | ---: | ---: |
| Runs that found the known problem | 30 of 37 | not measured |
| The same without the four largest changes | 21 of 27 | 8 of 9 |
| Runs of good changes with a false alarm | 2 of 64 | 0 of 16 |
| Time and cost of a good change, middle of runs that took turns | 10.6 s, $0.01 | 10.2 s, $0.01 |

- **One change we had picked as good was not.** Tenet said in every run that a test still described a route the change had removed. The
  author's next commit repaired that test.
- **Large changes are where the noise is.** On the changes with a problem, almost every finding was true. But of what
  `code-reads-as-expected` said, one in six was worth fixing and nearly half was a matter of taste.
- **What helped:** the contract now says that code already in the repository has to show the usual way, and that a missing comment alone
  breaks nothing. On six changes we had not used to find that wording, matters of taste fell from 0.92 to 0.17 for each run.
- **What it missed:** a second database index for the same columns, in seven runs of seven. The contract listed functions, types, helpers and
  dependencies, and reviewers read such a list as complete. With an index in the list it was found in one run of five, and in
  `ten-loans-a-month`, which has the same fault, in eight of eight instead of one of eight.

The faster version was checked on six of the changes with a problem, in turns with 0.1.1. It found the problem in 15 runs of 18, and 0.1.1 in 16.

One person's reading decided what was worth fixing, without knowing which wording had produced it.

### On a repository it had not seen

After 0.2.0 we tried it on a third private repository, in Rust, SQL and TypeScript. We wrote 14 contracts for it: the five that `tenet init` adds,
with a table of its modules, and nine taken from its own rules. Then we replayed 15 of its merged changes, twice each and the hardest two six
times.

| | |
| --- | --- |
| Time and cost of 14 changes, 1 to 40 files | 5 to 13 s, $0.00 to $0.17 |
| The largest change, 148 files, mostly deletions | 21 to 28 s, $0.20 to $0.50 |
| Changes that came back clean | 12 or 13 of 15 |
| All of its code at once, 165 files, three times | 40 to 46 s, $0.99 to $1.19 |
| Breaks of its own rules that we planted, one for each rule | 9 of 9 found, in one run each |

- **What it found was mostly true and small**: a check that was copied from another file, a parameter with one caller. Of what it said about the
  largest change, nearly half was a matter of taste. It said two things about the other 14: one is true, and one can be argued either way.
- **One finding mattered.** A check before a release compared the code with itself when the release was started by hand, so it could not fail.
  All three reviews of the whole code found it, and running the script showed it. In one of them the list
  was cut before it got there. So the coordinator now names the findings that would do harm, and they come first. It put this one first in six
  runs of six.
- **What it missed:** the setup for a feature that the largest change had replaced, in four runs of six. The authors removed it in their next
  change. And stored rows that a change keeps without saying until when, in six of six.

### False alarms on real changes

One private repository reviewed 24 of its changes with contracts of its own, and too much of what came back was a matter of taste. So we
took 363 findings that its reviewers had made, on the code as it was then, and asked checkers with different instructions about them again.
The agent that made this change decided from the code which ones were right. For the first third it had seen what the checkers said.

| | True findings that stood | False alarms that stood |
| --- | ---: | ---: |
| A third of them, used while tuning: 2.1.0 | 44 | 41 |
| The same: now | 44 | 29 |
| The rest, where the old and new checker did not agree: 2.1.0 | 8 | 27 |
| The same: now | 3 | 5 |

- **The rest was judged blind**, together with 40 findings that every checker had kept. Of those 40, 27 were true, 10 were false alarms and 3
  could be argued either way. So of everything that stood, about a third fewer false alarms are left, and about one true finding in 25 is lost.
- **What was lost** is mostly small: a parameter that nobody reads, a copy of a helper that the change did not make itself. Two matter more. One
  was a cleanup that is forgotten after a restart. The other was a doubt about who can use an approval, which nobody could prove.
- **Serious bugs stay, and one is less certain.** Of 25 reports of four such bugs, 2.1.0 kept 74 in 75 tries. With the final wording, nine of these
  reports stood in 25 of 27 tries. Both that fell were about a token that outlives its call, where the contract speaks of where a token is kept.
  An earlier wording lost that one in 4 tries of 9, because the finding was wrong about what follows. That is why the checker works it out itself.
- **It costs little.** The checker writes about 150 tokens for each question instead of 125.

The table is from the wording just before "work it out yourself" was added. With that, half of the first third came to 19 of 20 true findings and
15 of 21 false alarms, where the wording before it came to 20 and 15. In the first third, two findings also stood that 2.1.0 had thrown out. We
did not judge those.

### On itself

Tenet reviewed its own source 15 times while it was being written, and found 32 problems. Of these, 27 were fixed. One was a word that the
README now explains, and four were answered with a reason that it accepted. It refused a fifth reason and was right to.

Most were small: a stale comment, a message that did not say what to do next. These were not:

- It crashed on a file that it could not read.
- A step that failed could go unmentioned, in three ways.
- A reviewer that was corrected once could leave out an open problem, and nobody would hear of it.
- An accepted reason vanished from the text for the pull request when its file got one more line.

## What we tried and dropped

| Idea | What happened |
| --- | --- |
| One checker for a whole contract, after all of its reviewers | A third cheaper on 122 files, but 24 s and not 18, because it waits for the slowest reviewer and then has up to nine findings to go through |
| One reviewer for contracts that are close to each other | Found 97 of 110 (88%), no faster, a quarter cheaper |
| Two readers for each contract | Found nothing more |
| Showing a reviewer only the files its contract governs | Fine here. Missed the permission bug above in about 3 runs of 10 |
| Showing a quarter of a large change at a time | Missed the same bug in 5 runs of 11 |
| Asking every question twice from the start | A fifth faster, but found half as much: 1.6 problems a run and not 3.2, on one contract and 122 files, before the checker. The answer that comes first is often the one that found nothing |
| One round of lookups with 1,000 lines for each reviewer | Found 1.0 problems a run there, where three rounds found 3.8. With 300 lines it is 3.2 |
| Muse Ember 1.1 for small changes | Found 22 of 22, but took 17 s, and 5 of 16 good changes did not come back clean. With one round it takes 5 to 11 s on the 9 files, and finds the value that nothing reads in about half of the runs |
| Muse Ember 1.1 for small changes, in 0.3.0 | On low effort it found 22 of 23, like Haiku in the same hour, but 12 to 18 findings looked like false alarms, where Haiku had 2 or 3. It took 9 s and not 7, and cost more in all ($0.84 and $0.95, not $0.42 and $0.68), because each extra finding needs checking. On max effort it found the same 22 with 14 false alarms, in 15 s, and the longest took 87 s |
| Jev 1.14 as the checker | Answers in 0.15 s for $0.0001, but on 116 findings its probability could not tell the 23 that Sol throws out from the 93 it keeps. Below 0.5 it dropped 5 of the 23 and one of the 93. Only 14 findings reached 0.9, so few would skip the checker |
| Muse Ember 1.1, medium, for large changes | Slower in four runs of each, and found nothing more |
| DeepSeek V4.1 Flash, at its fastest host | Found 20 of 22, 13 of 16 good changes came back clean, and thought for up to 22,000 tokens |
| GPT-6 Luna, medium, at its fastest host | Found 21 of 22, but 13 of 16 good changes came back clean |
| GPT-6 Luna, low | Found 18 of 22 in 11 s |
| Haiku, medium, for large changes | Missed the permission bug in 4 runs of 5, and was no faster than Ember |
| Claude Sonnet 5.6 as the checker | Found 20 of 22, and cost half as much again |
| 96 or 128 questions at once, not 48 | No faster on 122 or 247 files, in runs that took turns |
| Searching the code in memory, not with git | No faster on the same two, although git needs ten times the work |
| Two rounds of lookups for the checker | A second slower, and it threw out true problems almost as often |
| Showing the checker the code around each finding and what calls it, before it asks | With the new instructions, 25 false alarms and not 29 stood on the tuning third, but five more true findings were lost. On the rest there was no difference. It took 70 lines of code |
| No lookups for the checker at all | Lost 11 of 45 true findings, and hardly any more false alarms went |
| Having the checker quote the line that decides it | It quoted the wrong line, and dropped the same true problems |
| Having a reviewer say for every leftover name what still needs it | Found one hard case in 6 runs of 12, where it is 9 of 12 without |
| Leaving out what code counted | On ten real changes, found the problem in 20 runs of 30 instead of 23, and `code-reads-as-expected` reported a third more, mostly matters of taste |
| Also listing definitions that look alike | Pointed at copies the reviewers find anyway, and missed the index above |
| Telling the checker that a wrong detail does not matter | Two wordings. Each kept a true claim every time, and let through 3 of 12 wrong ones, where the wording we have let through none |

## Known gaps

- `no-more-extensions` is usually missed. A sentence in an email still offers what the change took away, and no name links the two.
- A file that only moved into the wrong module was reported in 5 of 14 runs while there was nothing to quote, and in 3 of 3 since.
- The checker sometimes drops a true claim because it is wrong about what would follow. `cleaning-charge` lost its finding that way in
  5 of 26 runs. It was not seen in 175 claims that it dropped on real changes. Since it works out for itself what follows, it kept that one in 12 of 12.
- What a change leaves behind is still missed about one time in ten, even when the reviewer is shown the name and the code around it.
- A finding counts as right when its contract and file are right. Nothing checks what it says.
- When a change replaces a feature and leaves some of the old one, and no name links the two, that is usually missed too.
- Reviewers are not shown the commit message, so they call something unused when the author says that the next change needs it.
- The app is small and made up, and one person wrote both the changes and the answers.
- Each number comes from a few runs. Between identical runs, Tenet found 21 and 22 of the 23.

## See where the time goes

    tenet serve

Every run is recorded, and this shows each reviewer, what it asked for, how long it waited and what it cost. To see Tenet's own code as a
flame graph, run `bun --cpu-prof src/cli.ts` and open the file it writes in
[Speedscope](https://www.speedscope.app).

## Run them

    export OPENROUTER_API_KEY=...
    bun evals/run.ts --set all                  # 43 changes, about 2 minutes
    bun evals/run.ts --set hold                 # the half that was kept for checking
    bun evals/run.ts close-a-branch             # one change
    bun evals/run.ts --reasons                  # the disputes
    bun evals/run.ts --set all --plain anthropic/claude-haiku-5.5@medium    # one agent with every contract

To try another model, add `--review` or `--check` with a model and an effort, for example `--review openai/gpt-6-luna@low`. Run them after
changing a prompt, a model or what a reviewer is shown, and update the numbers above.

A case is one file in [`cases`](cases): what the author says, the edits, and which contracts they break and why. Add one when Tenet gets a real change
wrong. Write it from scratch, because this folder must not hold code from a private repository.
