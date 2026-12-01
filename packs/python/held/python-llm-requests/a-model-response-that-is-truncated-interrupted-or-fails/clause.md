## A model response that is truncated, interrupted or fails validation counts as a failed attempt and never as an answer.

Pack.

A response cut off by the token limit can still parse, and then reads as a complete but wrong answer. Check the finish
reason and the schema before accepting it.
