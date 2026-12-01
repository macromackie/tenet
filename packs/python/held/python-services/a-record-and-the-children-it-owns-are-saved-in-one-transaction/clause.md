## A record and the children it owns are saved in one transaction at one expected revision, and a rejected edit leaves them unchanged.

Pack.

Saving children separately lets a failure leave a record half updated, which no later read can tell from a real state.
