## A settings module decodes each environment value once and returns one named type that other code receives as an input.

Pack.

Decoding once gives one place where a missing or malformed value fails with a clear message. Other code takes the
decoded settings as an input, so a test can pass its own.
