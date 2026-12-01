## A program reads secrets from a file or standard input, never from a literal command-line argument, and never prints a token or request header.

Pack.

Command-line arguments appear in process lists and shell history, and printed headers end up in logs. Read the secret
from a file or a pipe, and print nothing that holds it.
