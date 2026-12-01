## A stored event is never edited, and consumers deduplicate events by event identity.

Pack.

An event records what happened. Editing it rewrites history for consumers that already acted, and delivery may repeat,
so consumers must tolerate a second copy.
