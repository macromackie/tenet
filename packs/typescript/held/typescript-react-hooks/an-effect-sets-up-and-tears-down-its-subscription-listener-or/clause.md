## An effect sets up and tears down its subscription, listener or timer in the same effect, and ignores results that arrive after unmount.

Pack.

An effect that subscribes without cleaning up leaks a listener per render, and a late result written after unmount
updates state that no longer exists.
