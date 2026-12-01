## A job's state is read only from its status field, and each transition is a conditional update within the declared transitions.

Pack.

A conditional update makes two workers racing on one job safe. Only the one whose condition still holds wins.
