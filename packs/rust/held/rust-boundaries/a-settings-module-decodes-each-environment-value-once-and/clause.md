## A settings module decodes each environment value once and returns one typed settings struct that other code receives as an input.

Pack.

Decoding once turns a missing or malformed value into one clear error at startup. Code that receives the struct cannot
read a value the settings module did not check.
