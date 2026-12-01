## A stored event is never edited, and consumers deduplicate events by event identity.

Pack.

Events are history, and history that changes cannot be replayed. Consumers see a retry as the same event, by its
identity.
