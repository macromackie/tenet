## Only the program's entry point ends the process, and it does so with an exit status from one declared closed set.

Pack.

A `sys.exit` deep in a library skips the caller's cleanup and cannot be tested. Raise instead, and let the entry point
map the error to a declared status.
